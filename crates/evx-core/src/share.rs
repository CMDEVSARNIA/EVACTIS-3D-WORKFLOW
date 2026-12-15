//! Splitting the work on a project between two people (ADR 0027): a full copy of the
//! project for a colleague, and what merging their copy back needs from it.
//!
//! Both copies keep the project's versions (`.evx-history`), so the newest version both
//! still hold, byte for byte, is where their work went separate ways (the merge base).
//! Studio saves a permanent version just before making the copy, so automatic pruning
//! cannot take that point away. Nothing here touches the network.

use crate::history::{self, Snapshot};
use crate::project::{self, ProjectLocation};
use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};

const CHUNK: usize = 4 << 20;

/// The files a copy of the project holds: the manifest, the media library (without
/// staging folders) and the versions.
fn project_files(loc: &ProjectLocation) -> Result<Vec<(PathBuf, u64)>, String> {
    let mut out = vec![];
    let meta = fs::metadata(&loc.manifest).map_err(|e| e.to_string())?;
    out.push((loc.manifest.clone(), meta.len()));
    for dir in [loc.root.join("media"), loc.root.join(history::HISTORY_DIR)] {
        if dir.is_dir() {
            walk(&dir, &mut out)?;
        }
    }
    Ok(out)
}

fn walk(dir: &Path, out: &mut Vec<(PathBuf, u64)>) -> Result<(), String> {
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry.file_name().to_string_lossy().to_string();
        // Unfinished imports and merges, and temporary record files.
        if name.starts_with(".import-") || name.ends_with(".tmp") {
            continue;
        }
        let kind = entry.file_type().map_err(|e| e.to_string())?;
        if kind.is_dir() {
            walk(&entry.path(), out)?;
        } else if kind.is_file() {
            out.push((entry.path(), entry.metadata().map_err(|e| e.to_string())?.len()));
        }
    }
    Ok(())
}

/// Copies `from` to `to` in chunks, reporting bytes; stops (Err "cancelled") on cancel.
fn copy_file(
    from: &Path,
    to: &Path,
    cancel: &AtomicBool,
    done: &mut u64,
    progress: &dyn Fn(u64),
) -> Result<(), String> {
    if let Some(parent) = to.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let mut src = fs::File::open(from).map_err(|e| format!("{}: {e}", from.display()))?;
    let mut dst = fs::File::create(to).map_err(|e| format!("{}: {e}", to.display()))?;
    let mut buf = vec![0u8; CHUNK];
    loop {
        if cancel.load(Ordering::Relaxed) {
            return Err("cancelled".into());
        }
        let n = src.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        dst.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        *done += n as u64;
        progress(*done);
    }
    dst.sync_all().map_err(|e| e.to_string())
}

/// Copies the project into `<dest_parent>/<project name>/` for a colleague: manifest,
/// media and versions. Refuses an existing folder and a destination inside the project.
/// Works in a hidden folder first, so a cancelled or failed copy leaves nothing that
/// looks like a project. `progress(done, total)` is in bytes.
pub fn copy_project(
    src: &ProjectLocation,
    dest_parent: &Path,
    cancel: &AtomicBool,
    progress: &dyn Fn(u64, u64),
) -> Result<ProjectLocation, String> {
    let name = src
        .manifest
        .file_stem()
        .ok_or("the project file has no name")?
        .to_string_lossy()
        .to_string();
    if !dest_parent.is_dir() {
        return Err(format!("{} is not a folder", dest_parent.display()));
    }
    let parent = dest_parent.canonicalize().map_err(|e| e.to_string())?;
    let root = src.root.canonicalize().map_err(|e| e.to_string())?;
    if parent.starts_with(&root) {
        return Err("choose a folder outside the project".into());
    }
    let dest = parent.join(&name);
    if dest.exists() {
        return Err(format!("{} already exists", dest.display()));
    }
    let temp = parent.join(format!(".{name}.copying"));
    if temp.exists() {
        fs::remove_dir_all(&temp).map_err(|e| e.to_string())?;
    }
    let files = project_files(src)?;
    let total: u64 = files.iter().map(|(_, n)| n).sum();
    let mut done = 0;
    progress(0, total);
    let result = (|| {
        for (file, _) in &files {
            let rel = file.strip_prefix(&src.root).map_err(|e| e.to_string())?;
            copy_file(file, &temp.join(rel), cancel, &mut done, &|d| progress(d, total))?;
        }
        fs::rename(&temp, &dest).map_err(|e| e.to_string())
    })();
    if let Err(e) = result {
        let _ = fs::remove_dir_all(&temp);
        return Err(e);
    }
    project::locate(&dest)
}

/// Copies one folder (an asset of the colleague's library) to `to`, through a hidden
/// `.import-…` sibling that Studio's start-up clean-up removes if the copy is cut short.
pub fn copy_folder(
    from: &Path,
    to: &Path,
    cancel: &AtomicBool,
    done: &mut u64,
    progress: &dyn Fn(u64),
) -> Result<(), String> {
    if to.exists() {
        return Ok(());
    }
    let name = to.file_name().ok_or("no folder name")?.to_string_lossy().to_string();
    let temp = to.with_file_name(format!(".import-merge-{name}"));
    if temp.exists() {
        fs::remove_dir_all(&temp).map_err(|e| e.to_string())?;
    }
    let mut files = vec![];
    walk(from, &mut files)?;
    let result = (|| {
        for (file, _) in &files {
            let rel = file.strip_prefix(from).map_err(|e| e.to_string())?;
            copy_file(file, &temp.join(rel), cancel, done, progress)?;
        }
        fs::rename(&temp, to).map_err(|e| e.to_string())
    })();
    if result.is_err() {
        let _ = fs::remove_dir_all(&temp);
    }
    result
}

/// Bytes in a folder (what copying it would write), staging folders excluded.
pub fn folder_bytes(dir: &Path) -> Result<u64, String> {
    let mut files = vec![];
    walk(dir, &mut files)?;
    Ok(files.iter().map(|(_, n)| n).sum())
}

/// The newest version both projects hold with the same content: where the two copies
/// went separate ways. None when they share no version (not a copy of this project, or
/// the shared versions were deleted).
pub fn merge_base(
    mine: &ProjectLocation,
    theirs: &ProjectLocation,
) -> Result<Option<(Snapshot, Vec<u8>)>, String> {
    for snap in history::list(theirs)? {
        let Ok(ours) = history::read(mine, &snap.id) else { continue };
        if history::read(theirs, &snap.id)? == ours {
            return Ok(Some((snap, ours)));
        }
    }
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::history::SnapshotKind;
    use std::cell::Cell;

    fn temp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("evx-share-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    fn project(at: &Path) -> ProjectLocation {
        fs::create_dir_all(at).unwrap();
        let loc = project::create(at, "Plant", b"{\"v\":1}").unwrap();
        let asset = loc.root.join("media/ab12");
        fs::create_dir_all(asset.join("tiles/f")).unwrap();
        fs::write(asset.join("asset.json"), "{}").unwrap();
        fs::write(asset.join("tiles/f/0.jpg"), vec![7u8; 9000]).unwrap();
        fs::create_dir_all(loc.root.join("media/.import-x")).unwrap();
        fs::write(loc.root.join("media/.import-x/part"), "half").unwrap();
        loc
    }

    #[test]
    fn copies_a_project_with_its_versions_and_finds_where_they_split() {
        let d = temp("copy");
        let mine = project(&d.join("a"));
        history::take(&mine, "Opened", SnapshotKind::Auto, "2026-12-15T10:00:00Z").unwrap();
        project::save_manifest(&mine, b"{\"v\":2}").unwrap();
        history::take(&mine, "Copy for a colleague", SnapshotKind::Manual, "2026-12-15T11:00:00Z")
            .unwrap();
        fs::create_dir_all(d.join("usb")).unwrap();
        let last = Cell::new((0, 0));
        let theirs =
            copy_project(&mine, &d.join("usb"), &AtomicBool::new(false), &|a, b| last.set((a, b)))
                .unwrap();
        assert_eq!(theirs.root, d.join("usb").canonicalize().unwrap().join("Plant"));
        assert_eq!(fs::read(&theirs.manifest).unwrap(), b"{\"v\":2}");
        assert_eq!(fs::read(theirs.root.join("media/ab12/tiles/f/0.jpg")).unwrap().len(), 9000);
        assert!(!theirs.root.join("media/.import-x").exists());
        let (done, total) = last.get();
        assert_eq!(done, total);
        assert!(total > 9000);

        // Each works on; the base is the version taken for the copy.
        project::save_manifest(&mine, b"{\"v\":3}").unwrap();
        history::take(&mine, "Auto", SnapshotKind::Auto, "2026-12-15T12:00:00Z").unwrap();
        project::save_manifest(&theirs, b"{\"v\":4}").unwrap();
        history::take(&theirs, "Auto", SnapshotKind::Auto, "2026-12-15T12:30:00Z").unwrap();
        let (snap, bytes) = merge_base(&mine, &theirs).unwrap().unwrap();
        assert_eq!(snap.label, "Copy for a colleague");
        assert_eq!(bytes, b"{\"v\":2}");

        // An unrelated project shares nothing.
        let other = project(&d.join("b"));
        project::save_manifest(&other, b"{\"other\":1}").unwrap();
        history::take(&other, "Opened", SnapshotKind::Auto, "2026-12-15T10:00:00Z").unwrap();
        assert!(merge_base(&mine, &other).unwrap().is_none());
        let _ = fs::remove_dir_all(d);
    }

    #[test]
    fn refuses_existing_folders_and_copies_into_itself_and_cleans_up_on_cancel() {
        let d = temp("refuse");
        let mine = project(&d.join("a"));
        let no = AtomicBool::new(false);
        assert!(copy_project(&mine, &mine.root.join("media"), &no, &|_, _| {}).is_err());
        fs::create_dir_all(d.join("dest/Plant")).unwrap();
        assert!(copy_project(&mine, &d.join("dest"), &no, &|_, _| {})
            .unwrap_err()
            .contains("already exists"));
        fs::create_dir_all(d.join("dest2")).unwrap();
        let err = copy_project(&mine, &d.join("dest2"), &AtomicBool::new(true), &|_, _| {});
        assert_eq!(err.unwrap_err(), "cancelled");
        assert_eq!(fs::read_dir(d.join("dest2")).unwrap().count(), 0);

        // Asset folders: copied once, through a staging folder.
        let mut done = 0;
        let to = d.join("dest2/ab12");
        copy_folder(&mine.root.join("media/ab12"), &to, &no, &mut done, &|_| {}).unwrap();
        assert!(to.join("tiles/f/0.jpg").is_file());
        assert!(!d.join("dest2/.import-merge-ab12").exists());
        let _ = fs::remove_dir_all(d);
    }
}
