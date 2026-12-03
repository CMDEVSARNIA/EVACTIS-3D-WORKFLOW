//! Command-line arguments shared by Studio and Viewer.
//!
//! - a positional path: the file Explorer asked us to open (file association)
//! - `--smoke-test <report.json>`: start, let the UI report it rendered, write the
//!   report and exit. Used by the Windows install → launch → uninstall CI job.
//! - `--smoke-import <file>` (Studio): also import that file into a scratch project.
//! - `--smoke-preview` (Studio, with `--smoke-import` of a panorama): then add it as a
//!   scene, show the Tour preview and report how much of it is drawn (not black).

use std::path::PathBuf;

#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct LaunchArgs {
    pub open: Option<PathBuf>,
    pub smoke_test: Option<PathBuf>,
    /// Studio only: with --smoke-test, import this file into a scratch project.
    pub smoke_import: Option<PathBuf>,
    /// Studio only: with --smoke-import, show the imported panorama in the Tour preview
    /// and sample it.
    pub smoke_preview: bool,
    /// Viewer only: with --smoke-test, try this passphrase on an encrypted package.
    pub smoke_passphrase: Option<String>,
}

/// Parses arguments, excluding the program name. Unknown flags are ignored so that
/// Windows/WebView2 switches never stop the app from starting.
pub fn parse<I, S>(args: I) -> LaunchArgs
where
    I: IntoIterator<Item = S>,
    S: Into<String>,
{
    let mut out = LaunchArgs::default();
    let mut it = args.into_iter().map(Into::into);
    while let Some(arg) = it.next() {
        if arg == "--smoke-test" {
            out.smoke_test = it.next().map(PathBuf::from);
        } else if let Some(v) = arg.strip_prefix("--smoke-test=") {
            out.smoke_test = Some(PathBuf::from(v));
        } else if arg == "--smoke-passphrase" {
            out.smoke_passphrase = it.next();
        } else if let Some(v) = arg.strip_prefix("--smoke-passphrase=") {
            out.smoke_passphrase = Some(v.to_owned());
        } else if arg == "--smoke-preview" {
            out.smoke_preview = true;
        } else if arg == "--smoke-import" {
            out.smoke_import = it.next().map(PathBuf::from);
        } else if let Some(v) = arg.strip_prefix("--smoke-import=") {
            out.smoke_import = Some(PathBuf::from(v));
        } else if !arg.starts_with('-') && out.open.is_none() {
            out.open = Some(PathBuf::from(arg));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_file_and_smoke_flag() {
        let a = parse(["C:\\Sites\\Riverside.evx", "--smoke-test", "out.json"]);
        assert_eq!(a.open, Some(PathBuf::from("C:\\Sites\\Riverside.evx")));
        assert_eq!(a.smoke_test, Some(PathBuf::from("out.json")));
        assert_eq!(parse(["--smoke-test=r.json"]).smoke_test, Some(PathBuf::from("r.json")));
        let i = parse(["--smoke-test", "r.json", "--smoke-import", "D:\\12k.jpg"]);
        assert_eq!(i.smoke_import, Some(PathBuf::from("D:\\12k.jpg")));
        assert_eq!(i.open, None);
        assert!(!i.smoke_preview);
        let p = parse(["--smoke-test", "r.json", "--smoke-import", "D:\\12k.jpg", "--smoke-preview"]);
        assert!(p.smoke_preview);
        assert_eq!(p.open, None);
        let v = parse(["Riverside.evx", "--smoke-test", "r.json", "--smoke-passphrase", "a b"]);
        assert_eq!(v.smoke_passphrase.as_deref(), Some("a b"));
        assert_eq!(v.open, Some(PathBuf::from("Riverside.evx")));
    }

    #[test]
    fn ignores_unknown_flags_and_empty_input() {
        assert_eq!(parse(Vec::<String>::new()), LaunchArgs::default());
        let a = parse(["--some-webview-switch", "a.evxproj", "b.evxproj"]);
        assert_eq!(a.open, Some(PathBuf::from("a.evxproj")));
        assert_eq!(a.smoke_test, None);
    }
}
