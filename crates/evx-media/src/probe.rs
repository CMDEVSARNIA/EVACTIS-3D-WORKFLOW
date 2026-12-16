//! Identifies and validates a file before anything is copied or decoded in full.

use crate::error::{MediaError, Result};
use image::ImageReader;
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ImageLayout {
    /// 2:1 equirectangular.
    Mono,
    /// 1:1, left eye on top.
    StereoTopBottom,
    /// 4:1, left eye on the left.
    StereoSideBySide,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum Probe {
    Panorama {
        width: u32,
        height: u32,
        layout: ImageLayout,
        hdr: bool,
        format: String,
    },
    Video,
    Glb,
    Splat {
        format: String,
    },
    /// A floor plan: any aspect ratio, raster only.
    Plan {
        width: u32,
        height: u32,
    },
    /// An album photo: any aspect ratio.
    Photo {
        width: u32,
        height: u32,
    },
    Audio {
        format: String,
    },
    /// A PDF document.
    Document,
    /// A camera original holding two fisheye images and the camera's lens calibration
    /// (Insta360 `.insp`); stitched on import into a `width` × `height` panorama.
    DualFisheye {
        width: u32,
        height: u32,
        model: String,
    },
}

/// Largest sound or document accepted (an hour of uncompressed stereo is ~600 MB).
pub const MAX_FILE_BYTES: u64 = 1 << 30;

fn head(path: &Path, n: usize) -> Result<Vec<u8>> {
    use std::io::Read;
    let len = std::fs::metadata(path)?.len();
    if len > MAX_FILE_BYTES {
        return Err(MediaError::Invalid(format!(
            "the file is {} MB; the maximum is {} MB",
            len >> 20,
            MAX_FILE_BYTES >> 20
        )));
    }
    let mut buf = vec![0u8; n];
    let mut f = std::fs::File::open(path)?;
    let mut read = 0;
    while read < n {
        let k = f.read(&mut buf[read..])?;
        if k == 0 {
            break;
        }
        read += k;
    }
    buf.truncate(read);
    Ok(buf)
}

/// Sounds the Viewer's webviews play: WAV, MP3, Ogg (Vorbis/Opus), M4A/AAC, FLAC.
/// Checked by content, not just the extension.
pub fn probe_audio(path: &Path) -> Result<Probe> {
    let e = ext(path);
    let h = head(path, 16)?;
    let ok = match e.as_str() {
        "wav" => h.len() >= 12 && &h[0..4] == b"RIFF" && &h[8..12] == b"WAVE",
        "mp3" => h.starts_with(b"ID3") || (h.len() >= 2 && h[0] == 0xFF && h[1] & 0xE0 == 0xE0),
        "ogg" | "oga" | "opus" => h.starts_with(b"OggS"),
        "m4a" | "aac" => {
            (h.len() >= 8 && &h[4..8] == b"ftyp")
                || (h.len() >= 2 && h[0] == 0xFF && h[1] & 0xF6 == 0xF0)
        }
        "flac" => h.starts_with(b"fLaC"),
        "" => return Err(MediaError::Invalid("the file has no extension".into())),
        other => {
            return Err(MediaError::Invalid(format!(
                ".{other} files are not supported as sounds (use WAV, MP3, OGG, M4A or FLAC)"
            )))
        }
    };
    if !ok {
        return Err(MediaError::Invalid(format!(
            "this is not a valid .{e} sound file"
        )));
    }
    Ok(Probe::Audio { format: e })
}

/// PDF documents, checked by their header.
pub fn probe_document(path: &Path) -> Result<Probe> {
    let e = ext(path);
    if e != "pdf" {
        return Err(MediaError::Invalid(if e.is_empty() {
            "the file has no extension".into()
        } else {
            format!(".{e} files are not supported as documents: export a PDF first")
        }));
    }
    // The header may follow a little junk; readers accept it within the first 1 KB.
    let h = head(path, 1024)?;
    if !h.windows(5).any(|w| w == b"%PDF-") {
        return Err(MediaError::Invalid("this is not a valid PDF file".into()));
    }
    Ok(Probe::Document)
}

/// Album photos: JPG, PNG, WebP or TIFF, any aspect ratio.
pub fn probe_photo(path: &Path) -> Result<Probe> {
    let e = ext(path);
    if !matches!(e.as_str(), "jpg" | "jpeg" | "png" | "webp" | "tif" | "tiff") {
        return Err(MediaError::Invalid(if e.is_empty() {
            "the file has no extension".into()
        } else {
            format!(".{e} files are not supported as photos")
        }));
    }
    let reader = ImageReader::open(path)?.with_guessed_format()?;
    reader
        .format()
        .ok_or_else(|| MediaError::Invalid("not a readable image".into()))?;
    let (width, height) = reader.into_dimensions()?;
    if width.max(height) > MAX_PANORAMA_WIDTH {
        return Err(MediaError::Invalid(format!(
            "the photo is {width}×{height} px; the maximum is {MAX_PANORAMA_WIDTH} px per side"
        )));
    }
    Ok(Probe::Photo { width, height })
}

/// Largest panorama accepted (32K × 16K); beyond this decoding needs > 1.5 GB RAM.
pub const MAX_PANORAMA_WIDTH: u32 = 32_768;
/// Below this width a panorama looks soft on a 1080p screen; imported with a warning.
pub const RECOMMENDED_MIN_WIDTH: u32 = 6_000;

fn ext(path: &Path) -> String {
    path.extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
}

/// Ratio check with 1 % tolerance (stitchers often produce 8000×3999 and similar).
fn ratio_is(w: u32, h: u32, r: f64) -> bool {
    ((w as f64 / h as f64) / r - 1.0).abs() <= 0.01
}

/// Ratio check exposed for video frames, which use the same 2:1 / 1:1 / 4:1 rules.
pub fn layout_for(width: u32, height: u32) -> Option<ImageLayout> {
    if height == 0 {
        None
    } else if ratio_is(width, height, 2.0) {
        Some(ImageLayout::Mono)
    } else if ratio_is(width, height, 1.0) {
        Some(ImageLayout::StereoTopBottom)
    } else if ratio_is(width, height, 4.0) {
        Some(ImageLayout::StereoSideBySide)
    } else {
        None
    }
}

pub fn probe(path: &Path) -> Result<Probe> {
    let e = ext(path);
    match e.as_str() {
        "jpg" | "jpeg" | "png" | "tif" | "tiff" | "hdr" => probe_image(path, &e),
        "mp4" | "mov" | "m4v" | "mkv" | "webm" => Ok(Probe::Video),
        "glb" => Ok(Probe::Glb),
        "ply" | "splat" | "ksplat" | "spz" => Ok(Probe::Splat { format: e }),
        // Insta360 photo originals hold the two fisheye images and the lens calibration;
        // Studio stitches them (ADR 0028). Video originals still need an export.
        "insp" => probe_insp(path),
        "insv" => Err(MediaError::Unstitched(
            "this is an original Insta360 video (.insv); Studio stitches Insta360 photos only: \
             export it from Insta360 Studio as an equirectangular MP4, then import that file"
                .into(),
        )),
        "" => Err(MediaError::Invalid("the file has no extension".into())),
        other => Err(MediaError::Invalid(format!(
            ".{other} files are not supported"
        ))),
    }
}

fn probe_image(path: &Path, e: &str) -> Result<Probe> {
    let reader = ImageReader::open(path)?.with_guessed_format()?;
    let format = reader
        .format()
        .ok_or_else(|| MediaError::Invalid("not a readable image".into()))?;
    let (width, height) = reader.into_dimensions()?;
    if width > MAX_PANORAMA_WIDTH {
        return Err(MediaError::Invalid(format!(
            "panorama is {width} px wide; the maximum is {MAX_PANORAMA_WIDTH} px"
        )));
    }
    let layout = layout_for(width, height).ok_or_else(|| {
        MediaError::Invalid(format!(
            "{width}×{height} is not a 360° panorama: expected 2:1 (or 1:1 / 4:1 for stereo)"
        ))
    })?;
    Ok(Probe::Panorama {
        width,
        height,
        layout,
        hdr: e == "hdr",
        format: format!("{format:?}").to_lowercase(),
    })
}

/// An Insta360 photo original: the camera's calibration and two square lenses side by side.
fn probe_insp(path: &Path) -> Result<Probe> {
    let cal = crate::insp::read_calibration(path)?;
    let (width, height) = ImageReader::open(path)?
        .with_guessed_format()?
        .into_dimensions()
        .map_err(|_| crate::insp::unsupported("the picture inside cannot be read"))?;
    if width != 2 * height || width > MAX_PANORAMA_WIDTH {
        return Err(crate::insp::unsupported(&format!(
            "its picture is {width}×{height}, not two square lenses side by side"
        )));
    }
    Ok(Probe::DualFisheye {
        width,
        height,
        model: cal.model,
    })
}

/// Floor plans are raster images (PDF and vector plans need a renderer; export a PNG).
pub fn probe_plan(path: &Path) -> Result<Probe> {
    let e = ext(path);
    if !matches!(e.as_str(), "jpg" | "jpeg" | "png" | "tif" | "tiff") {
        return Err(MediaError::Invalid(
            if e == "pdf" || e == "svg" || e == "dwg" || e == "dxf" {
                format!(".{e} plans are not supported yet: export the plan as a PNG or JPG first")
            } else if e.is_empty() {
                "the file has no extension".into()
            } else {
                format!(".{e} files are not supported as floor plans")
            },
        ));
    }
    let reader = ImageReader::open(path)?.with_guessed_format()?;
    reader
        .format()
        .ok_or_else(|| MediaError::Invalid("not a readable image".into()))?;
    let (width, height) = reader.into_dimensions()?;
    if width.max(height) > MAX_PANORAMA_WIDTH {
        return Err(MediaError::Invalid(format!(
            "the plan is {width}×{height} px; the maximum is {MAX_PANORAMA_WIDTH} px per side"
        )));
    }
    Ok(Probe::Plan { width, height })
}
