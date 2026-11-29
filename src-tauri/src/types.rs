use serde::{Deserialize, Serialize};
use std::collections::HashMap;

// ─── FITS Header ────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct FitsHeader {
    pub simple: bool,
    pub bitpix: i32,
    pub naxis: i32,
    pub naxis1: i32,
    pub naxis2: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub naxis3: Option<i32>,
    pub bscale: f64,
    pub bzero: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub object: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub date_obs: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub exptime: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ccd_temp: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub filter: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub instrume: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub telescop: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gain: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub offset: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub imagetyp: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub xbinning: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ybinning: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bayerpat: Option<String>,
    pub raw: HashMap<String, serde_json::Value>,
}

// ─── Scanner Types ──────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FitsFileRef {
    pub filename: String,
    pub path: String,
    pub size_bytes: u64,
    pub modified_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionScanNode {
    pub date: String,
    pub path: String,
    pub lights: Vec<FitsFileRef>,
    pub flats: Vec<FitsFileRef>,
    pub darks: Vec<FitsFileRef>,
    pub biases: Vec<FitsFileRef>,
    pub total_size_bytes: u64,
    pub has_notes: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FilterScanNode {
    pub name: String,
    pub path: String,
    pub sessions: Vec<SessionScanNode>,
    pub other_files: Vec<OtherEntry>,
    pub total_size_bytes: u64,
    pub has_notes: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectScanNode {
    pub name: String,
    pub path: String,
    pub filters: Vec<FilterScanNode>,
    pub total_size_bytes: u64,
    pub has_notes: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanResult {
    pub root_path: String,
    pub projects: Vec<ProjectScanNode>,
    pub scan_duration_ms: u64,
    pub project_headers: HashMap<String, FitsHeader>,
}

// ─── Masters Types ──────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MasterFileEntry {
    pub filename: String,
    pub path: String,
    pub size_bytes: u64,
    pub format: String,
    pub exposure_time: f64,
    pub ccd_temp: Option<f64>,
    pub binning: Option<i32>,
    pub resolution: Option<String>,
    pub camera: String,
    pub temp_source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OtherEntry {
    pub name: String,
    pub path: String,
    pub size_bytes: u64,
    pub is_dir: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MastersLibrary {
    pub darks: Vec<MasterFileEntry>,
    pub biases: Vec<MasterFileEntry>,
    pub dark_flats: Vec<MasterFileEntry>,
    pub other_files: Vec<OtherEntry>,
    pub root_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MasterMatch {
    pub dark: Option<MasterFileEntry>,
    pub bias: Option<MasterFileEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    pub imported: usize,
    pub files: Vec<String>,
}

// ─── Scan Progress ──────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanProgress {
    pub phase: String,
    pub current: usize,
    pub total: usize,
    pub file_path: String,
}

// ─── Preview Queue Types ────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewQueueState {
    /// Navigation-window prefetch (selected frame ±3).
    pub completed: usize,
    pub total: usize,
    pub active: bool,
    /// "Cache all previews" sweep — runs behind the window, survives navigation.
    pub bulk_completed: usize,
    pub bulk_total: usize,
    pub bulk_active: bool,
}

// ─── FITS Preview Types ─────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FitsPreviewResult {
    pub image_data: String,
    pub width: u32,
    pub height: u32,
    pub original_width: u32,
    pub original_height: u32,
    pub header: FitsHeader,
}

// ─── File Operation Types ───────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CopyFailure {
    pub file: String,
    pub error: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CopyResult {
    pub copied: Vec<String>,
    pub skipped: Vec<String>,
    pub failed: Vec<CopyFailure>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashResult {
    pub success: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

// ─── Sub Analysis Types ─────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubAnalysis {
    /// 0.0 when the frame has a `verdict`: no star stands in its statistic.
    pub median_fwhm: f32,
    pub median_eccentricity: f32,
    pub stars_detected: usize,
    /// `trailed`, `defocused` or `noStars` when the frame could not be measured.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub verdict: Option<String>,
    /// `analyzer::ANALYSIS_VERSION` of the measurement that produced it.
    pub version: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyzeProgress {
    pub current: usize,
    pub total: usize,
    pub file_path: String,
}

// ─── Star Detail Types ──────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StarDetail {
    pub x: f32,
    pub y: f32,
    pub fwhm: f32,
    pub eccentricity: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StarsDetailResult {
    pub stars: Vec<StarDetail>,
    pub image_width: u32,
    pub image_height: u32,
    pub median_fwhm: f32,
}

// ─── Settings ───────────────────────────────────────────────────────────────

fn default_preview_cache_limit_mb() -> u32 {
    500
}

fn default_preview_concurrency() -> u32 {
    std::thread::available_parallelism()
        .map(|n| n.get() as u32)
        .unwrap_or(4)
        .min(8)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub root_folder: Option<String>,
    pub theme: String,
    pub cache_path: String,
    pub dark_temp_tolerance: f64,
    pub auto_scan_on_startup: bool,
    pub weather_lat: Option<f64>,
    pub weather_lon: Option<f64>,
    #[serde(default)]
    pub daylight_timezone: Option<String>,
    #[serde(default)]
    pub planner_targets: Option<serde_json::Value>,
    #[serde(default)]
    pub horizon_profile: Option<serde_json::Value>,
    #[serde(default)]
    pub wbpp_export_settings: Option<serde_json::Value>,
    #[serde(default)]
    pub exclude_patterns: String,
    #[serde(default)]
    pub converter_output_path: Option<String>,
    #[serde(default)]
    pub new_project_filter_presets: Vec<String>,
    #[serde(default = "default_preview_cache_limit_mb")]
    pub preview_cache_limit_mb: u32,
    #[serde(default = "default_preview_concurrency")]
    pub preview_concurrency: u32,
    /// Keys without a typed field (frontend-only settings) so they round-trip
    /// through `set_setting` instead of being dropped.
    #[serde(flatten, default)]
    pub extra: std::collections::HashMap<String, serde_json::Value>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            root_folder: None,
            theme: "dark".to_string(),
            cache_path: String::new(),
            dark_temp_tolerance: 2.0,
            auto_scan_on_startup: true,
            weather_lat: None,
            weather_lon: None,
            daylight_timezone: None,
            planner_targets: None,
            horizon_profile: None,
            wbpp_export_settings: None,
            exclude_patterns: String::new(),
            converter_output_path: None,
            new_project_filter_presets: Vec::new(),
            preview_cache_limit_mb: default_preview_cache_limit_mb(),
            preview_concurrency: default_preview_concurrency(),
            extra: std::collections::HashMap::new(),
        }
    }
}

// ─── Converter Types ────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RawFileInfo {
    pub path: String,
    pub filename: String,
    pub size_bytes: u64,
    pub format: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversionResult {
    pub total: usize,
    pub succeeded: usize,
    pub skipped: usize,
    pub failed: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversionProgress {
    pub current: usize,
    pub total: usize,
    pub filename: String,
    pub source_path: String,
    pub success: bool,
    pub skipped: bool,
    pub error: Option<String>,
}

#[cfg(test)]
mod app_settings_tests {
    use super::AppSettings;

    // Mirrors set_setting's merge logic (serialize -> insert key -> deserialize)
    // without needing a Tauri AppHandle. Guards against a key silently vanishing
    // because AppSettings has no matching field for it (the plannerTargets bug).
    #[test]
    fn arbitrary_key_round_trips_through_app_settings() {
        let mut obj = serde_json::to_value(AppSettings::default()).unwrap();
        obj.as_object_mut()
            .unwrap()
            .insert("plannerTargets".to_string(), serde_json::json!([{"id": "NGC 224"}]));

        let settings: AppSettings = serde_json::from_value(obj).unwrap();

        assert_eq!(
            settings.planner_targets,
            Some(serde_json::json!([{"id": "NGC 224"}]))
        );
    }

    #[test]
    fn horizon_profile_round_trips_through_app_settings() {
        let mut obj = serde_json::to_value(AppSettings::default()).unwrap();
        obj.as_object_mut().unwrap().insert(
            "horizonProfile".to_string(),
            serde_json::json!({ "points": [{ "az": 0, "alt": 14 }, { "az": 90, "alt": 7 }], "name": "home.hrz" }),
        );

        let settings: AppSettings = serde_json::from_value(obj).unwrap();

        assert_eq!(
            settings.horizon_profile,
            Some(serde_json::json!({
                "points": [{ "az": 0, "alt": 14 }, { "az": 90, "alt": 7 }],
                "name": "home.hrz"
            }))
        );
    }

    #[test]
    fn wbpp_export_settings_round_trips_through_app_settings() {
        let mut obj = serde_json::to_value(AppSettings::default()).unwrap();
        obj.as_object_mut()
            .unwrap()
            .insert("wbppExportSettings".to_string(), serde_json::json!({"moonMinSepDeg": 45}));

        let settings: AppSettings = serde_json::from_value(obj).unwrap();

        assert_eq!(
            settings.wbpp_export_settings,
            Some(serde_json::json!({"moonMinSepDeg": 45}))
        );
    }

    fn round_trip(key: &str, value: serde_json::Value) -> serde_json::Value {
        let mut obj = serde_json::to_value(AppSettings::default()).unwrap();
        obj.as_object_mut().unwrap().insert(key.to_string(), value);
        let settings: AppSettings = serde_json::from_value(obj).unwrap();
        serde_json::to_value(settings).unwrap()
    }

    #[test]
    fn keys_without_a_field_survive_round_trip() {
        let cases = [
            ("skymapMode", serde_json::json!("planner")),
            ("plannerAltAzGrid", serde_json::json!(true)),
            ("plannerHips", serde_json::Value::Null),
            ("plannerHips", serde_json::json!("nsns-rgb")),
            ("plannerPlanets", serde_json::json!(false)),
            ("plannerMinorBodies", serde_json::json!(true)),
            ("dashboardSort", serde_json::json!({"key": "name", "dir": "asc"})),
        ];
        for (key, value) in cases {
            let out = round_trip(key, value.clone());
            assert_eq!(out.get(key), Some(&value), "key {key} lost");
        }
    }

    #[test]
    fn typed_field_round_trips_alongside_extra_key() {
        let mut obj = serde_json::to_value(AppSettings::default()).unwrap();
        let m = obj.as_object_mut().unwrap();
        m.insert("darkTempTolerance".to_string(), serde_json::json!(3.5));
        m.insert("skymapMode".to_string(), serde_json::json!("planner"));
        let settings: AppSettings = serde_json::from_value(obj).unwrap();
        assert_eq!(settings.dark_temp_tolerance, 3.5);
        let out = serde_json::to_value(&settings).unwrap();
        assert_eq!(out["darkTempTolerance"], serde_json::json!(3.5));
        assert_eq!(out["skymapMode"], serde_json::json!("planner"));
        assert_eq!(out["previewConcurrency"], serde_json::json!(settings.preview_concurrency));
    }

    #[test]
    fn settings_without_extra_keys_load() {
        let json = serde_json::to_string(&AppSettings::default()).unwrap();
        let settings: AppSettings = serde_json::from_str(&json).unwrap();
        assert!(settings.theme == "dark");
    }
}

// ─── Import source ──────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportSourceFile {
    pub path: String,
    pub filename: String,
    pub size_bytes: u64,
    /// `"light"` or `"flat"`.
    pub kind: String,
    pub header: FitsHeader,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnreadableFile {
    pub path: String,
    pub error: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportSourceScan {
    pub files: Vec<ImportSourceFile>,
    pub unreadable: Vec<UnreadableFile>,
}
