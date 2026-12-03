//! Smoke-test report written by `--smoke-test <path>`: proves the installed app
//! started, loaded its bundled UI in WebView2 and could talk to the Rust core.

use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SmokeReport {
    pub app: String,
    pub version: String,
    /// Reported by the UI once it has rendered.
    pub ui_ready: bool,
    pub user_agent: String,
    pub location: String,
    /// Network requests the UI saw attempted (must be empty).
    pub blocked_requests: Vec<String>,
    pub error: Option<String>,
    /// What the run verified beyond start-up (e.g. a media import), for the log.
    #[serde(default)]
    pub checks: Vec<String>,
    /// Studio `--smoke-preview` runs: the share (0 to 1) of the Tour preview's pixels
    /// that are not black once the imported panorama is shown. Null in other runs.
    #[serde(default)]
    pub preview_lit: Option<f64>,
}

/// Below this share of lit pixels the Tour preview counts as black: the panorama was
/// not drawn (e.g. WebGL refused its tiles). The smoke panorama is a bright test
/// pattern, so a working preview is close to 1.
pub const PREVIEW_MIN_LIT: f64 = 0.5;

impl SmokeReport {
    pub fn failure(app: &str, version: &str, error: impl Into<String>) -> Self {
        Self {
            app: app.into(),
            version: version.into(),
            ui_ready: false,
            user_agent: String::new(),
            location: String::new(),
            blocked_requests: vec![],
            error: Some(error.into()),
            checks: vec![],
            preview_lit: None,
        }
    }

    pub fn passed(&self) -> bool {
        self.ui_ready
            && self.error.is_none()
            && self.blocked_requests.is_empty()
            && self.preview_lit.is_none_or(|lit| lit >= PREVIEW_MIN_LIT)
    }

    /// For runs that were asked to sample the preview: a report without a sample is an
    /// error, so a run that skipped the preview can never pass.
    pub fn require_preview(&mut self) {
        if self.preview_lit.is_none() && self.error.is_none() {
            self.error = Some("the Tour preview was not sampled".into());
        }
    }

    pub fn write(&self, path: &Path) -> std::io::Result<()> {
        if let Some(dir) = path.parent().filter(|d| !d.as_os_str().is_empty()) {
            std::fs::create_dir_all(dir)?;
        }
        std::fs::write(path, serde_json::to_vec_pretty(self).map_err(std::io::Error::other)?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_and_judges_pass_fail() {
        let path = std::env::temp_dir().join(format!("evx-smoke-{}/r.json", std::process::id()));
        let ok = SmokeReport {
            app: "EVACTIS 3DWORKFLOW Viewer".into(),
            version: "0.1.0".into(),
            ui_ready: true,
            user_agent: "Edg/1".into(),
            location: "http://tauri.localhost/".into(),
            blocked_requests: vec![],
            error: None,
            checks: vec!["import: ok".into()],
            preview_lit: None,
        };
        ok.write(&path).unwrap();
        let back: SmokeReport = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        assert_eq!(back, ok);
        assert!(ok.passed());
        assert!(!SmokeReport::failure("x", "0", "timeout").passed());
        let mut leaked = ok.clone();
        leaked.blocked_requests.push("https://example.com".into());
        assert!(!leaked.passed());
        std::fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn a_black_or_missing_preview_fails() {
        let mut lit = SmokeReport::failure("EVACTIS 3DWORKFLOW Studio", "1.5.0", "x");
        lit.error = None;
        lit.ui_ready = true;
        lit.preview_lit = Some(0.97);
        assert!(lit.passed());
        let mut black = lit.clone();
        black.preview_lit = Some(0.0);
        assert!(!black.passed());
        let mut skipped = lit.clone();
        skipped.preview_lit = None;
        assert!(skipped.passed(), "runs without --smoke-preview are judged as before");
        skipped.require_preview();
        assert!(!skipped.passed());
        assert_eq!(skipped.error.as_deref(), Some("the Tour preview was not sampled"));
        // An earlier error is kept, not replaced.
        let mut failed = SmokeReport::failure("x", "0", "import failed");
        failed.require_preview();
        assert_eq!(failed.error.as_deref(), Some("import failed"));
        // Older reports (no previewLit) still read.
        let old: SmokeReport = serde_json::from_str(
            r#"{"app":"a","version":"1","uiReady":true,"userAgent":"","location":"","blockedRequests":[],"error":null}"#,
        )
        .unwrap();
        assert_eq!(old.preview_lit, None);
    }
}
