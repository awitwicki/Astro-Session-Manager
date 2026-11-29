use std::collections::HashMap;
use std::num::NonZeroUsize;
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

use astroimage::star_measure::analysis_mode::{measure_raw_frame, FrameOptions, FrameSummary, Verdict};
use astroimage::star_measure::raw::read_raw_frame;
use lru::LruCache;
use rayon::prelude::*;
use tauri::Emitter;

use crate::cancellation;
use crate::single_flight::SingleFlight;
use crate::types::{AnalyzeProgress, StarDetail, StarsDetailResult, SubAnalysis};

/// Version of the numbers `SubAnalysis` carries. A cached result with another
/// version (or none: the pre-2 `ImageAnalyzer` results) is not comparable with
/// a fresh one, so the app sets it aside until the sub is analysed again.
/// Bump it whenever the measurement changes what it reports — a test pins
/// rustafits' own `MEASURE_VERSION` as the reminder — and keep
/// `ANALYSIS_VERSION` in `src/lib/subAnalysis.ts` equal (a web test checks).
pub const ANALYSIS_VERSION: u32 = 2;

/// Files measured at the same time. A measurement is parallel inside and
/// holds a 26 MP frame as f32 plus its working planes (hundreds of MB), so
/// the batch runs few files at once on one shared pool instead of one per
/// core.
const CONCURRENT_FILES: usize = 2;

/// The pool every measurement's inner work runs on.
fn measure_pool() -> &'static Arc<rayon::ThreadPool> {
    static POOL: OnceLock<Arc<rayon::ThreadPool>> = OnceLock::new();
    POOL.get_or_init(|| Arc::new(rayon::ThreadPoolBuilder::new().build().unwrap()))
}

/// The pool a batch spreads its files over.
fn file_pool() -> &'static rayon::ThreadPool {
    static POOL: OnceLock<rayon::ThreadPool> = OnceLock::new();
    POOL.get_or_init(|| {
        rayon::ThreadPoolBuilder::new()
            .num_threads(CONCURRENT_FILES)
            .build()
            .unwrap()
    })
}

/// One file measured: the frame figures and the per-star detail behind them.
struct Measured {
    sub: SubAnalysis,
    detail: StarsDetailResult,
}

/// Measure a FITS / XISF frame with rustafits' Analysis-mode measurement at
/// its defaults (6 σ matched filter, Moffat β = 4, the brightest 500 good
/// stars). A Bayer mosaic is measured on its green sites, on the native grid,
/// and star positions are in file row order — the pixel space the preview is
/// rendered in, so the overlays line up.
fn measure_file(file_path: &str) -> Result<Measured, String> {
    let pool = measure_pool();
    let opts = FrameOptions::default();

    let mut frame = pool
        .install(|| read_raw_frame(Path::new(file_path)))
        .map_err(|e| format!("Analysis failed for {}: {:#}", file_path, e))?;
    frame.drop_unmeasured_planes();

    let pm = measure_raw_frame(&frame, &opts, Some(pool));
    let summary = FrameSummary::from_measurement(&pm, &opts);

    // The stars the frame figures were computed on: saturated and extended
    // fits would only smear the FWHM map.
    let stars: Vec<StarDetail> = pm
        .stars
        .iter()
        .filter(|fit| fit.flags.in_statistic())
        .map(|fit| StarDetail {
            x: fit.x as f32,
            y: fit.y as f32,
            fwhm: fit.fwhm() as f32,
            eccentricity: fit.eccentricity() as f32,
        })
        .collect();

    Ok(Measured {
        sub: SubAnalysis {
            median_fwhm: summary.median_fwhm as f32,
            median_eccentricity: summary.median_eccentricity as f32,
            stars_detected: summary.stars_detected,
            verdict: summary.verdict.map(|v| {
                match v {
                    Verdict::Trailed => "trailed",
                    Verdict::Defocused => "defocused",
                    Verdict::NoStars => "noStars",
                }
                .to_string()
            }),
            version: ANALYSIS_VERSION,
        },
        detail: StarsDetailResult {
            stars,
            image_width: frame.w as u32,
            image_height: frame.h as u32,
            median_fwhm: summary.median_fwhm as f32,
        },
    })
}

// ─── Stars detail cache ─────────────────────────────────────────────────────
//
// Per-star detail (heatmap / tilt overlays) is expensive — a full
// measurement of the file. Cache results by path so navigating back to a
// frame (or prefetching neighbors via the preview queue) is instant, and
// single-flight the computation so the queue worker and a direct
// `analyze_stars_detail` command never analyze the same file twice at once.
// ~32 KB per entry worst case (1000 stars) → 256 entries ≤ 8 MB.

const STARS_CACHE_ENTRIES: usize = 256;

static STARS_CACHE: OnceLock<Mutex<LruCache<String, Arc<StarsDetailResult>>>> = OnceLock::new();
static STARS_FLIGHT: OnceLock<SingleFlight<Result<Arc<StarsDetailResult>, String>>> =
    OnceLock::new();

fn stars_cache() -> &'static Mutex<LruCache<String, Arc<StarsDetailResult>>> {
    STARS_CACHE.get_or_init(|| {
        Mutex::new(LruCache::new(NonZeroUsize::new(STARS_CACHE_ENTRIES).unwrap()))
    })
}

fn stars_flight() -> &'static SingleFlight<Result<Arc<StarsDetailResult>, String>> {
    STARS_FLIGHT.get_or_init(SingleFlight::new)
}

/// Fast path for the preview-queue worker: cache check only, with LRU promotion.
pub fn try_stars_cache(file_path: &str) -> Option<Arc<StarsDetailResult>> {
    stars_cache().lock().unwrap().get(file_path).cloned()
}

/// Cached + single-flighted star detail. Used by both the queue worker
/// (prefetch) and the `analyze_stars_detail` command (on demand).
pub fn stars_detail_cached(file_path: &str) -> Result<Arc<StarsDetailResult>, String> {
    if let Some(hit) = try_stars_cache(file_path) {
        return Ok(hit);
    }
    stars_flight().run(file_path, || {
        if let Some(hit) = try_stars_cache(file_path) {
            return Ok(hit);
        }
        let result = Arc::new(measure_file(file_path)?.detail);
        store_stars(file_path, Arc::clone(&result));
        Ok(result)
    })
}

fn store_stars(file_path: &str, detail: Arc<StarsDetailResult>) {
    stars_cache().lock().unwrap().put(file_path.to_string(), detail);
}

pub fn analyze_batch(
    file_paths: &[String],
    window: Option<&tauri::Window>,
) -> HashMap<String, SubAnalysis> {
    let total = file_paths.len();
    if total == 0 {
        return HashMap::new();
    }

    let counter = AtomicUsize::new(0);
    let results = Mutex::new(HashMap::with_capacity(total));
    let window = window.cloned();

    log::info!("[analyze] starting batch of {} files", total);

    file_pool().install(|| {
        file_paths.par_iter().for_each(|file_path| {
            if cancellation::is_cancelled("analyze") {
                return;
            }

            match measure_file(file_path) {
                Ok(measured) => {
                    // The per-star detail came with the measurement: keep it,
                    // so opening the frame shows its overlays at once.
                    store_stars(file_path, Arc::new(measured.detail));
                    results.lock().unwrap().insert(file_path.clone(), measured.sub);
                }
                Err(e) => {
                    log::warn!("{}", e);
                }
            }

            // Emit progress AFTER analysis completes — so the progress bar
            // reflects actually finished files, not just started ones.
            let current = counter.fetch_add(1, Ordering::Relaxed) + 1;
            if let Some(ref w) = window {
                let _ = w.emit(
                    "analyze:progress",
                    AnalyzeProgress {
                        current,
                        total,
                        file_path: file_path.clone(),
                    },
                );
            }
        });
    });

    log::info!("[analyze] batch complete");
    results.into_inner().unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fits_writer::{write_fits_u16, FitsMetadata};

    /// `ANALYSIS_VERSION` marks which cached results are comparable. When
    /// rustafits changes what its measurement reports it bumps
    /// `MEASURE_VERSION`; this failing is the reminder to bump ours (here and
    /// in `src/lib/subAnalysis.ts`) so the app asks for a reanalysis.
    #[test]
    fn analysis_version_tracks_the_measurement() {
        assert_eq!(astroimage::star_measure::MEASURE_VERSION, 8);
        assert_eq!(ANALYSIS_VERSION, 2);
    }

    /// A grid of round Gaussian stars (σ = 1.5 px, FWHM 3.53 px) of rising
    /// brightness on a flat sky with a little deterministic noise.
    fn star_field(w: usize, h: usize) -> (Vec<u16>, Vec<(f64, f64)>) {
        let mut centres = Vec::new();
        for gy in 0..8 {
            for gx in 0..8 {
                centres.push((40.3 + gx as f64 * 60.0, 40.7 + gy as f64 * 60.0));
            }
        }
        let mut seed = 0x2545_F491u32;
        let mut pixels = vec![0u16; w * h];
        for y in 0..h {
            for x in 0..w {
                seed ^= seed << 13;
                seed ^= seed >> 17;
                seed ^= seed << 5;
                let noise = (seed % 41) as f64 - 20.0;
                let mut v = 1000.0 + noise;
                for (i, &(cx, cy)) in centres.iter().enumerate() {
                    let (dx, dy) = (x as f64 - cx, y as f64 - cy);
                    let r2 = dx * dx + dy * dy;
                    if r2 < 400.0 {
                        // Peaks from 3000 to 21900 ADU: equal peaks would
                        // read as a clipped plateau, i.e. saturated stars.
                        let amplitude = 3000.0 + 300.0 * i as f64;
                        v += amplitude * (-r2 / (2.0 * 1.5 * 1.5)).exp();
                    }
                }
                pixels[y * w + x] = v.clamp(0.0, 65535.0) as u16;
            }
        }
        (pixels, centres)
    }

    #[test]
    fn measures_a_synthetic_star_field_in_file_pixels() {
        let (w, h) = (512usize, 512usize);
        let (pixels, centres) = star_field(w, h);
        let path = std::env::temp_dir().join(format!("asm-analyzer-{}.fits", std::process::id()));
        write_fits_u16(
            &path,
            &pixels,
            &FitsMetadata {
                width: w,
                height: h,
                exptime: Some(60.0),
                gain: None,
                date_obs: None,
                instrume: None,
                bayerpat: None,
            },
        )
        .unwrap();

        let measured = measure_file(&path.to_string_lossy());
        let _ = std::fs::remove_file(&path);
        let Measured { sub, detail } = measured.unwrap();

        assert_eq!(sub.version, ANALYSIS_VERSION);
        assert_eq!(sub.verdict, None);
        assert!((sub.median_fwhm - 3.53).abs() < 0.35, "fwhm {}", sub.median_fwhm);
        assert!(sub.median_eccentricity < 0.3, "ecc {}", sub.median_eccentricity);
        assert_eq!((detail.image_width, detail.image_height), (w as u32, h as u32));
        assert_eq!(detail.median_fwhm, sub.median_fwhm);
        assert!(detail.stars.len() >= 56, "{} of 64 stars", detail.stars.len());

        // Positions are in the file's own rows: the grid is not symmetric
        // top-to-bottom (first row at y = 40.7, last at 460.7), so a flipped
        // result would miss every centre.
        for star in &detail.stars {
            let near = centres
                .iter()
                .any(|&(cx, cy)| (star.x as f64 - cx).abs() < 0.5 && (star.y as f64 - cy).abs() < 0.5);
            assert!(near, "star at ({}, {}) is on no grid centre", star.x, star.y);
        }
    }
}
