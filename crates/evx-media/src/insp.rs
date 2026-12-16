//! Insta360 photo originals (`.insp`): what the camera wrote, before any stitching.
//!
//! An `.insp` is a JPEG whose frame holds the two fisheye images side by side (on the
//! X5 at 72 MP: 11904 × 5952, two 5952 px squares). After the JPEG data the camera
//! appends a trailer with its metadata, including the factory lens calibration that
//! the stitcher needs (`rig::Rig`). This module reads that calibration and nothing
//! else; it never runs or trusts anything in the file beyond numbers it checks.
//!
//! Layout (little-endian), as documented by open-source readers (Gyroflow's
//! telemetry-parser and exiftool, ADR 0028):
//!
//! - the file ends with a 72-byte footer: 32 bytes, `u32` trailer size (counted from
//!   the end of the file, footer included), `u32` version, the ASCII magic below;
//! - before the footer, records are stored data first, each followed by a 6-byte
//!   descriptor `u8 format, u8 id, u32 size`, so they are walked backwards;
//! - record id 1 (format 1) is a protobuf message with, among others: field 2 the
//!   camera model, 27 the sensor window, 68 the lens-guard state and 111 the
//!   calibration ("offset", version 6) as text.
//!
//! The version 6 calibration string is `2_` then, per lens, 27 numbers (`xi, fx, fy,
//! cx, cy, yaw, pitch, roll, tx, ty, tz, d0..d12, frame width, frame height, lens type`)
//! and a packed tail `(version << 16) | (flags << 8) | type`. The model is the unified
//! sphere (Mei) projection with a 13-term distortion; `stitch.rs` implements it.

use crate::error::{MediaError, Result};
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::Path,
};

pub const MAGIC: &[u8; 32] = b"8db42d694ccc418790edff439fe026bf";
const FOOTER: u64 = 72;
/// Trailers hold thumbnails and motion data; anything near this is not a trailer.
const MAX_TRAILER: u64 = 64 << 20;
/// The metadata message is a few kilobytes; refuse anything absurd.
const MAX_METADATA: usize = 1 << 20;

/// One lens as calibrated by the factory, in the calibration frame's pixels.
#[derive(Debug, Clone, PartialEq)]
pub struct LensCalibration {
    /// Mei mirror parameter.
    pub xi: f64,
    pub fx: f64,
    pub fy: f64,
    /// Principal point within this lens's half of the frame.
    pub cx: f64,
    pub cy: f64,
    /// Orientation (degrees) and position (metres) of the lens on the body.
    pub yaw: f64,
    pub pitch: f64,
    pub roll: f64,
    pub t: [f64; 3],
    /// Distortion terms (see `rig::MeiLens`).
    pub d: [f64; 13],
    pub lens_type: u32,
}

/// The sensor window the image was read from, when it is not the whole calibration
/// frame (`window_crop_info`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WindowCrop {
    pub src_w: u32,
    pub src_h: u32,
    pub dst_w: u32,
    pub dst_h: u32,
    pub crop_x: i64,
    pub crop_y: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Calibration {
    /// "Insta360 X5", as the camera names itself.
    pub model: String,
    pub lenses: [LensCalibration; 2],
    /// Size of one lens's square in the calibration frame (pixels).
    pub lens_size: f64,
    pub crop: Option<WindowCrop>,
    /// Lens guard or accessory state (0 = none).
    pub guard: u64,
}

pub(crate) fn unsupported(why: &str) -> MediaError {
    MediaError::Unstitched(format!(
        "Studio cannot stitch this Insta360 original ({why}); export it from Insta360 \
         Studio as an equirectangular JPG, then import that file"
    ))
}

/// Reads the lens calibration from an `.insp` file.
pub fn read_calibration(path: &Path) -> Result<Calibration> {
    let mut f = File::open(path).map_err(|e| MediaError::ReadSource(e.to_string()))?;
    let len = f.metadata()?.len();
    if len < FOOTER {
        return Err(unsupported("the file is too short"));
    }
    let mut footer = [0u8; FOOTER as usize];
    f.seek(SeekFrom::Start(len - FOOTER))?;
    f.read_exact(&mut footer)?;
    if &footer[40..72] != MAGIC {
        return Err(unsupported("no Insta360 metadata at the end of the file"));
    }
    let size = u32::from_le_bytes(footer[32..36].try_into().expect("4 bytes")) as u64;
    if size < FOOTER || size > len || size > MAX_TRAILER {
        return Err(unsupported("its metadata block is damaged"));
    }
    let mut trailer = vec![0u8; size as usize];
    f.seek(SeekFrom::Start(len - size))?;
    f.read_exact(&mut trailer)?;
    parse_trailer(&trailer)
}

/// Parses a whole trailer (from its first byte through the footer).
pub fn parse_trailer(trailer: &[u8]) -> Result<Calibration> {
    let meta = metadata_record(trailer).ok_or_else(|| unsupported("no camera metadata"))?;
    parse_metadata(meta)
}

/// Finds record id 1 (protobuf) by walking the descriptors backwards from the footer.
fn metadata_record(t: &[u8]) -> Option<&[u8]> {
    let mut end = t.len().checked_sub(FOOTER as usize)?;
    for _ in 0..256 {
        let desc = t.get(end.checked_sub(6)?..end)?;
        let (format, id) = (desc[0], desc[1]);
        let size = u32::from_le_bytes(desc[2..6].try_into().ok()?) as usize;
        let start = (end - 6).checked_sub(size)?;
        if id == 1 && format == 1 {
            return (size <= MAX_METADATA).then(|| &t[start..end - 6]);
        }
        end = start;
    }
    None
}

/// A protobuf field as stored: varint or length-delimited (others are skipped).
enum Value<'a> {
    Int(u64),
    Bytes(&'a [u8]),
    Other,
}

fn varint(b: &[u8], i: &mut usize) -> Option<u64> {
    let mut v = 0u64;
    for shift in (0..64).step_by(7) {
        let c = *b.get(*i)?;
        *i += 1;
        v |= ((c & 0x7f) as u64) << shift;
        if c < 0x80 {
            return Some(v);
        }
    }
    None
}

fn fields(b: &[u8]) -> Option<Vec<(u64, Value<'_>)>> {
    let mut out = vec![];
    let mut i = 0;
    while i < b.len() {
        let key = varint(b, &mut i)?;
        let v = match key & 7 {
            0 => Value::Int(varint(b, &mut i)?),
            1 => {
                i = i.checked_add(8).filter(|&e| e <= b.len())?;
                Value::Other
            }
            2 => {
                let n = varint(b, &mut i)? as usize;
                let end = i.checked_add(n).filter(|&e| e <= b.len())?;
                let s = &b[i..end];
                i = end;
                Value::Bytes(s)
            }
            5 => {
                i = i.checked_add(4).filter(|&e| e <= b.len())?;
                Value::Other
            }
            _ => return None,
        };
        out.push((key >> 3, v));
    }
    Some(out)
}

fn parse_metadata(meta: &[u8]) -> Result<Calibration> {
    let fs = fields(meta).ok_or_else(|| unsupported("its camera metadata is damaged"))?;
    let bytes = |n: u64| {
        fs.iter().find_map(|(f, v)| match v {
            Value::Bytes(b) if *f == n => Some(*b),
            _ => None,
        })
    };
    let int = |n: u64| {
        fs.iter().find_map(|(f, v)| match v {
            Value::Int(x) if *f == n => Some(*x),
            _ => None,
        })
    };
    let model = bytes(2)
        .map(|b| String::from_utf8_lossy(b).trim().to_string())
        .unwrap_or_default();
    let offset = bytes(111)
        .and_then(|b| std::str::from_utf8(b).ok())
        .ok_or_else(|| unsupported("this camera's lens calibration is not one Studio reads yet"))?;
    let (lenses, lens_size) = parse_offset_v6(offset)?;
    let crop = bytes(27).and_then(|b| {
        let f = fields(b)?;
        let g = |n: u64| {
            f.iter().find_map(|(k, v)| match v {
                Value::Int(x) if *k == n => Some(*x),
                _ => None,
            })
        };
        // Offsets are signed varints (two's complement) in the message.
        let s = |n: u64| g(n).map(|x| x as i64).unwrap_or(0);
        Some(WindowCrop {
            src_w: g(1)? as u32,
            src_h: g(2)? as u32,
            dst_w: g(3)? as u32,
            dst_h: g(4)? as u32,
            crop_x: s(5),
            crop_y: s(6),
        })
    });
    if let Some(c) = crop {
        let sane = |v: u32| (16..=65_536).contains(&v);
        if !(sane(c.src_w) && sane(c.src_h) && sane(c.dst_w) && sane(c.dst_h)) {
            return Err(unsupported("its sensor window is damaged"));
        }
    }
    Ok(Calibration {
        model,
        lenses,
        lens_size,
        crop,
        guard: int(68).unwrap_or(0),
    })
}

/// Parses a version 6 calibration string; returns both lenses and one lens's size in
/// the calibration frame.
pub fn parse_offset_v6(s: &str) -> Result<([LensCalibration; 2], f64)> {
    const PER_LENS: usize = 27;
    let v: Vec<f64> = s
        .trim()
        .trim_end_matches('\0')
        .split('_')
        .map(|t| t.trim().parse::<f64>())
        .collect::<std::result::Result<_, _>>()
        .map_err(|_| unsupported("its lens calibration is damaged"))?;
    if v.len() != 2 + 2 * PER_LENS || v[0] != 2.0 || !v.iter().all(|x| x.is_finite()) {
        return Err(unsupported(
            "its lens calibration is not the two-lens kind Studio reads",
        ));
    }
    let tail = *v.last().expect("checked length") as u64;
    if tail >> 16 != 6 {
        return Err(unsupported(
            "its lens calibration is a version Studio does not read yet",
        ));
    }
    // Flag 5 marks a mirrored first lens (other bodies); the X5 writes 4.
    if (tail >> 8) & 0xff == 5 {
        return Err(unsupported(
            "its first lens is mirrored, which Studio does not handle yet",
        ));
    }
    let frame_w = v[1 + 24];
    let frame_h = v[1 + 25];
    if !(frame_w > 0.0 && frame_h > 0.0 && (frame_w - 2.0 * frame_h).abs() < 1.0) {
        return Err(unsupported(
            "its calibration frame is not two square lenses side by side",
        ));
    }
    let lens_size = frame_w / 2.0;
    let lens = |i: usize| -> Result<LensCalibration> {
        let p = &v[1 + i * PER_LENS..1 + (i + 1) * PER_LENS];
        if p[24] != frame_w || p[25] != frame_h {
            return Err(unsupported("its lenses are calibrated in different frames"));
        }
        let l = LensCalibration {
            xi: p[0],
            fx: p[1],
            fy: p[2],
            // The second lens's centre is stated in the whole frame.
            cx: p[3] - i as f64 * lens_size,
            cy: p[4],
            yaw: p[5],
            pitch: p[6],
            roll: p[7],
            t: [p[8], p[9], p[10]],
            d: p[11..24].try_into().expect("13 terms"),
            lens_type: p[26] as u32,
        };
        let inside = |c: f64| c > 0.0 && c < lens_size;
        if !(l.xi >= 0.0 && l.fx > 0.0 && l.fy > 0.0 && inside(l.cx) && inside(l.cy)) {
            return Err(unsupported("its lens calibration is out of range"));
        }
        if l.t.iter().any(|t| t.abs() > 0.5)
            || [l.yaw, l.pitch, l.roll].iter().any(|a| a.abs() > 360.0)
        {
            return Err(unsupported("its lens calibration is out of range"));
        }
        Ok(l)
    };
    Ok(([lens(0)?, lens(1)?], lens_size))
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// A real X5 calibration, as the camera writes it (from a published sample shot,
    /// CrossRow dataset, CC BY 4.0; ADR 0028).
    pub(crate) const X5_V6: &str = "2_2.000000_4250.980_4252.040_2694.860_2687.890_0.259_0.394_90.314_0.000000_0.000000_0.000000_0.25711361_1.10377765_1.11679482_-6.33896017_0.00000000_-0.00072329_0.00039265_-0.00051118_0.00558156_0.00198227_-0.00078039_0.01032981_-0.00436142_10752_5376_113_2.000000_4280.480_4282.510_8063.180_2697.290_0.037_0.207_89.608_0.000539_0.000122_-0.031734_0.22568275_1.54844034_-0.85855061_-3.69352102_0.00000000_-0.00040396_-0.00227349_0.00007593_0.01309380_0.00132678_-0.00227207_0.01200581_-0.02899113_10752_5376_113_394240";

    fn pb_bytes(field: u64, b: &[u8]) -> Vec<u8> {
        let mut out = vec![];
        let mut put = |mut v: u64| loop {
            let c = (v & 0x7f) as u8;
            v >>= 7;
            if v == 0 {
                out.push(c);
                break;
            }
            out.push(c | 0x80);
        };
        put(field << 3 | 2);
        put(b.len() as u64);
        out.extend_from_slice(b);
        out
    }

    /// A minimal trailer: a thumbnail-like record, the metadata record, the footer.
    pub(crate) fn trailer(meta: &[u8]) -> Vec<u8> {
        let mut t = vec![0xAAu8; 100];
        t.extend_from_slice(&[0, 2]);
        t.extend_from_slice(&100u32.to_le_bytes());
        t.extend_from_slice(meta);
        t.extend_from_slice(&[1, 1]);
        t.extend_from_slice(&(meta.len() as u32).to_le_bytes());
        let size = (t.len() + 72) as u32;
        t.extend_from_slice(&[0u8; 32]);
        t.extend_from_slice(&size.to_le_bytes());
        t.extend_from_slice(&3u32.to_le_bytes());
        t.extend_from_slice(MAGIC);
        t
    }

    pub(crate) fn x5_metadata() -> Vec<u8> {
        let mut m = pb_bytes(2, b"Insta360 X5");
        m.extend(pb_bytes(111, X5_V6.as_bytes()));
        // window_crop_info: 5376 × 5376 read whole.
        m.extend(pb_bytes(
            27,
            &[
                0x08, 0x80, 0x2a, 0x10, 0x80, 0x2a, 0x18, 0x80, 0x2a, 0x20, 0x80, 0x2a,
            ],
        ));
        m
    }

    #[test]
    fn reads_an_x5_calibration() {
        let c = parse_trailer(&trailer(&x5_metadata())).unwrap();
        assert_eq!(c.model, "Insta360 X5");
        assert_eq!(c.lens_size, 5376.0);
        assert_eq!(c.guard, 0);
        assert_eq!(
            c.crop,
            Some(WindowCrop {
                src_w: 5376,
                src_h: 5376,
                dst_w: 5376,
                dst_h: 5376,
                crop_x: 0,
                crop_y: 0
            })
        );
        let [a, b] = &c.lenses;
        assert_eq!(
            (a.xi, a.fx, a.cx, a.roll, a.lens_type),
            (2.0, 4250.98, 2694.86, 90.314, 113)
        );
        // The second lens's centre comes back into its own half.
        assert!((b.cx - (8063.18 - 5376.0)).abs() < 1e-9);
        assert_eq!(b.t, [0.000539, 0.000122, -0.031734]);
        assert_eq!(a.d[0], 0.25711361);
        assert_eq!(b.d[12], -0.02899113);
    }

    #[test]
    fn refuses_what_it_cannot_stitch() {
        let code = |r: Result<Calibration>| match r {
            Err(MediaError::Unstitched(m)) => m,
            other => panic!("expected unstitched, got {other:?}"),
        };
        // No calibration at all.
        let m = code(parse_trailer(&trailer(&pb_bytes(2, b"Insta360 X5"))));
        assert!(m.contains("not one Studio reads"), "{m}");
        // Another version, a mirrored lens, a damaged number, a wrong count.
        let v3 = X5_V6.replace("_394240", "_197632");
        assert!(code(parse_offset_v6(&v3).map(|_| unreachable!())).contains("version"));
        let mirrored = X5_V6.replace("_394240", &format!("_{}", (6 << 16) | (5 << 8) | 113));
        assert!(code(parse_offset_v6(&mirrored).map(|_| unreachable!())).contains("mirrored"));
        assert!(parse_offset_v6(&X5_V6.replace("4250.980", "x")).is_err());
        assert!(parse_offset_v6(&X5_V6.replacen("2_", "", 1)).is_err());
        // Damaged trailers: wrong magic, sizes past the end, a truncated message.
        let mut t = trailer(&x5_metadata());
        let n = t.len();
        t[n - 1] = b'x';
        assert!(read_from_bytes(&t).is_err());
        let mut t = trailer(&x5_metadata());
        t[n - 40..n - 36].copy_from_slice(&u32::MAX.to_le_bytes());
        assert!(read_from_bytes(&t).is_err());
        let meta = x5_metadata();
        assert!(parse_trailer(&trailer(&meta[..meta.len() - 3])).is_err());
    }

    fn read_from_bytes(b: &[u8]) -> Result<Calibration> {
        let dir = std::env::temp_dir().join(format!("evx-insp-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let p = dir.join(format!("t{}.insp", b.len()));
        std::fs::write(&p, b).unwrap();
        let r = read_calibration(&p);
        let _ = std::fs::remove_file(&p);
        r
    }

    /// A real X5 trailer (MIT, see tests/fixtures/insta360/README.md): an index-table
    /// layout from a later firmware, read by the same walk.
    #[test]
    fn reads_a_real_x5_trailer() {
        let p =
            Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/insta360/x5_indexed.insv");
        let c = read_calibration(&p).unwrap();
        assert_eq!(c.model, "Insta360 X5");
        assert_eq!(c.lens_size, 5376.0);
        assert_eq!(c.lenses[0].lens_type, 113);
        assert_eq!(c.lenses[0].fx, 4324.428);
        // The video sensor window: 5312 of 5376.
        let crop = c.crop.unwrap();
        assert_eq!((crop.src_w, crop.dst_w), (5376, 5312));
    }
}
