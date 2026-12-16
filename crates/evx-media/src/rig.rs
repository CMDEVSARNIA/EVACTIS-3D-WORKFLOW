//! Stitching with a camera's own factory calibration (Insta360 `.insp`, ADR 0028).
//!
//! Each lens follows the unified sphere (Mei) model, a published camera model for
//! wide fisheye lenses: a direction `P` in the lens's frame (`x` right, `y` down, `z`
//! forward) maps to `m = (X, Y) / (Z + xi·|P|)`, then a 13-term distortion moves `m`
//! (radial in `r² = |m|²` up to `r¹⁰`, plus tangential and thin-prism terms), and
//! `u = cx + fx·xd`, `v = cy + fy·yd` is the pixel. The calibration string gives the
//! terms, each lens's orientation as yaw/pitch/roll (applied as `Ry(pitch + 90°) ·
//! Rz(yaw) · Rx(roll)`, the first lens turned a half turn about its axis) and its
//! position on the body. The rig frame is the first lens's nominal pose.
//!
//! The two lenses sit about 32 mm apart, so near objects do not line up at the seam
//! if both lenses are treated as one point. Studio measures, around the seam, the
//! distance at which the two lenses agree best (both see a 20° band there), smooths it
//! and corrects the parallax with it across the blended seam (2° either side), fading the
//! correction out by 8° so the rest of each lens is drawn as the camera saw it. The lenses are matched
//! in brightness from that band and feathered over 4°.
//!
//! Checked against Insta360 Studio's own exports of real X5 shots (test
//! `matches_insta360_exports`, run by hand on samples kept outside the repository).

use crate::error::{MediaError, Result};
use crate::insp::Calibration;
use image::RgbImage;
use rayon::prelude::*;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

type Vec3 = [f64; 3];
type Mat3 = [[f64; 3]; 3];

/// How far from its axis a lens is used (the X5's lenses see 200°).
const MAX_ANGLE_DEG: f64 = 100.0;
/// Feathered seam width (degrees of difference between the two lenses' angles).
const BLEND_DEG: f64 = 4.0;
/// Parallax correction applies fully within this many degrees of the seam (the blended
/// band) and fades out by the second. A short fade follows Insta360 Studio's exports
/// best: 4-12° left up to 2 px (at 2976 px wide) of drift beside the seam (ADR 0028).
const PARALLAX_FADE_DEG: (f64, f64) = (2.0, 8.0);
/// Seam measurement: angle bins around the seam, the band either side of it, and the
/// inverse distances tried (0 = infinitely far, up to 1 / 0.25 m).
const SEAM_BINS: usize = 180;
const INV_STEPS: usize = 40;
const INV_MAX: f64 = 4.0;

fn dot(a: Vec3, b: Vec3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross(a: Vec3, b: Vec3) -> Vec3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
fn norm(a: Vec3) -> Vec3 {
    let n = dot(a, a).sqrt();
    [a[0] / n, a[1] / n, a[2] / n]
}
fn mul(a: &Mat3, b: &Mat3) -> Mat3 {
    let mut m = [[0.0; 3]; 3];
    for i in 0..3 {
        for j in 0..3 {
            m[i][j] = (0..3).map(|k| a[i][k] * b[k][j]).sum();
        }
    }
    m
}
fn transpose(a: &Mat3) -> Mat3 {
    let mut m = [[0.0; 3]; 3];
    for i in 0..3 {
        for j in 0..3 {
            m[i][j] = a[j][i];
        }
    }
    m
}
fn apply(a: &Mat3, v: Vec3) -> Vec3 {
    [dot(a[0], v), dot(a[1], v), dot(a[2], v)]
}
fn rot_x(t: f64) -> Mat3 {
    let (s, c) = t.sin_cos();
    [[1.0, 0.0, 0.0], [0.0, c, -s], [0.0, s, c]]
}
fn rot_y(t: f64) -> Mat3 {
    let (s, c) = t.sin_cos();
    [[c, 0.0, s], [0.0, 1.0, 0.0], [-s, 0.0, c]]
}
fn rot_z(t: f64) -> Mat3 {
    let (s, c) = t.sin_cos();
    [[c, -s, 0.0], [s, c, 0.0], [0.0, 0.0, 1.0]]
}

/// The calibration's rotation for one lens: world into that lens's camera frame.
fn lens_rotation(yaw: f64, pitch: f64, roll: f64, first: bool) -> Mat3 {
    let r = mul(
        &mul(
            &rot_y((pitch + 90.0).to_radians()),
            &rot_z(yaw.to_radians()),
        ),
        &rot_x(roll.to_radians()),
    );
    if first {
        mul(&r, &rot_z(std::f64::consts::PI))
    } else {
        r
    }
}

/// One calibrated lens, in source-image pixels.
#[derive(Debug, Clone)]
pub struct MeiLens {
    pub xi: f64,
    pub fx: f64,
    pub fy: f64,
    /// Principal point on the whole source image (the second lens includes its offset).
    pub cx: f64,
    pub cy: f64,
    pub d: [f64; 13],
    /// Rig frame into this lens's frame.
    pub rot: Mat3,
    /// Position of the lens in the rig (metres, rig frame).
    pub centre: Vec3,
}

impl MeiLens {
    fn distort(&self, mx: f64, my: f64) -> (f64, f64) {
        let d = &self.d;
        let r2 = mx * mx + my * my;
        let r4 = r2 * r2;
        let radial = 1.0 + r2 * (d[0] + r2 * (d[1] + r2 * (d[2] + r2 * (d[3] + r2 * d[4]))));
        let (tx, ty) = (d[5] + d[7] * r2, d[6] + d[8] * r2);
        let xd =
            mx * radial + (r2 + 2.0 * mx * mx) * tx + 2.0 * mx * my * ty + d[9] * r2 + d[11] * r4;
        let yd =
            my * radial + (r2 + 2.0 * my * my) * ty + 2.0 * mx * my * tx + d[10] * r2 + d[12] * r4;
        (xd, yd)
    }

    /// Where the rig direction `p` lands (pixel coordinates, pixel centres on integers),
    /// for a point at inverse distance `inv` (0 = far away), and its angle from the axis.
    pub fn project(&self, p: Vec3, inv: f64) -> Option<(f64, f64, f64)> {
        let q = [
            p[0] - self.centre[0] * inv,
            p[1] - self.centre[1] * inv,
            p[2] - self.centre[2] * inv,
        ];
        let c = apply(&self.rot, q);
        let n = dot(c, c).sqrt();
        let theta = (c[2] / n).clamp(-1.0, 1.0).acos();
        if theta > MAX_ANGLE_DEG.to_radians() {
            return None;
        }
        let den = c[2] + self.xi * n;
        if den <= 1e-9 {
            return None;
        }
        let (xd, yd) = self.distort(c[0] / den, c[1] / den);
        Some((self.cx + self.fx * xd, self.cy + self.fy * yd, theta))
    }

    /// The rig direction a pixel shows (far away). Used to render test shots.
    pub fn unproject(&self, x: f64, y: f64) -> Option<Vec3> {
        let (tx, ty) = ((x - self.cx) / self.fx, (y - self.cy) / self.fy);
        // Undo the distortion by fixed-point iteration (it is a small correction).
        let (mut mx, mut my) = (tx, ty);
        for _ in 0..50 {
            let (dx, dy) = self.distort(mx, my);
            mx += tx - dx;
            my += ty - dy;
        }
        let r2 = mx * mx + my * my;
        let disc = 1.0 + (1.0 - self.xi * self.xi) * r2;
        if disc < 0.0 {
            return None;
        }
        let k = (self.xi + disc.sqrt()) / (r2 + 1.0);
        let c = norm([k * mx, k * my, k - self.xi]);
        if c[2].clamp(-1.0, 1.0).acos() > MAX_ANGLE_DEG.to_radians() {
            return None;
        }
        Some(apply(&transpose(&self.rot), c))
    }
}

/// Both lenses of a camera, ready to stitch an image of the given size.
#[derive(Debug, Clone)]
pub struct Rig {
    pub lenses: [MeiLens; 2],
    /// The first lens's axis and two directions across it (rig frame): the seam is the
    /// circle 90° from the axis.
    axis: Vec3,
    e1: Vec3,
    e2: Vec3,
}

impl Rig {
    /// Builds the rig for a source image of `width` × `height` (two square lenses).
    pub fn from_calibration(cal: &Calibration, width: u32, height: u32) -> Result<Rig> {
        if width != 2 * height || height < 64 {
            return Err(MediaError::Unstitched(format!(
                "Studio cannot stitch this Insta360 original (its picture is {width}×{height}, \
                 not two square lenses side by side); export it from Insta360 Studio as an \
                 equirectangular JPG, then import that file"
            )));
        }
        let base = lens_rotation(0.0, 0.0, 90.0, true);
        let img_lens = height as f64;
        let mut lenses = Vec::with_capacity(2);
        for (i, l) in cal.lenses.iter().enumerate() {
            // The calibration frame → the recorded sensor window (when cropped) → this image.
            let (mut fx, mut fy, mut cx, mut cy, mut win_w, mut win_h) =
                (l.fx, l.fy, l.cx, l.cy, cal.lens_size, cal.lens_size);
            if let Some(c) = cal.crop {
                let k = c.src_w as f64 / cal.lens_size;
                cx = k * (cx + 0.5)
                    - 0.5
                    - ((c.src_w as f64 - c.dst_w as f64) / 2.0 + c.crop_x as f64);
                cy = k * (cy + 0.5)
                    - 0.5
                    - ((c.src_h as f64 - c.dst_h as f64) / 2.0 + c.crop_y as f64);
                fx *= k;
                fy *= k;
                (win_w, win_h) = (c.dst_w as f64, c.dst_h as f64);
            }
            let (sx, sy) = (
                (img_lens - 1.0) / (win_w - 1.0),
                (img_lens - 1.0) / (win_h - 1.0),
            );
            let rot = mul(
                &lens_rotation(l.yaw, l.pitch, l.roll, i == 0),
                &transpose(&base),
            );
            // The calibration's translation is the camera's: centre = -Rᵀ t.
            let rt = apply(&transpose(&rot), l.t);
            lenses.push(MeiLens {
                xi: l.xi,
                fx: fx * sx,
                fy: fy * sy,
                cx: cx * sx + i as f64 * img_lens,
                cy: cy * sy,
                d: l.d,
                rot,
                centre: [-rt[0], -rt[1], -rt[2]],
            });
        }
        // Put the rig's origin halfway between the lenses, so each is corrected by half.
        let mid: Vec3 = std::array::from_fn(|k| (lenses[0].centre[k] + lenses[1].centre[k]) / 2.0);
        for l in &mut lenses {
            for (c, m) in l.centre.iter_mut().zip(mid) {
                *c -= m;
            }
        }
        let lenses: [MeiLens; 2] = lenses.try_into().expect("two lenses");
        let axis = apply(&transpose(&lenses[0].rot), [0.0, 0.0, 1.0]);
        let e1 = norm(cross(axis, [0.0, 1.0, 0.0]));
        let e2 = cross(axis, e1);
        Ok(Rig {
            lenses,
            axis,
            e1,
            e2,
        })
    }

    fn seam_angle(&self, p: Vec3) -> f64 {
        dot(p, self.e2)
            .atan2(dot(p, self.e1))
            .rem_euclid(std::f64::consts::TAU)
    }

    /// A direction `theta` from the first lens's axis, at `phi` around it.
    fn around(&self, theta: f64, phi: f64) -> Vec3 {
        let (st, ct) = theta.sin_cos();
        let (sp, cp) = phi.sin_cos();
        std::array::from_fn(|k| ct * self.axis[k] + st * (cp * self.e1[k] + sp * self.e2[k]))
    }
}

/// Luminance of the source at a quarter of its size, for measuring the seam.
struct Small {
    w: usize,
    h: usize,
    px: Vec<f32>,
}

impl Small {
    fn new(src: &RgbImage) -> Small {
        let (w, h) = ((src.width() / 4) as usize, (src.height() / 4) as usize);
        let px = (0..w * h)
            .into_par_iter()
            .map(|i| {
                let (x, y) = ((i % w) as u32 * 4, (i / w) as u32 * 4);
                let mut s = 0.0;
                for dy in 0..4 {
                    for dx in 0..4 {
                        let p = src.get_pixel(x + dx, y + dy).0;
                        s += 0.2126 * p[0] as f32 + 0.7152 * p[1] as f32 + 0.0722 * p[2] as f32;
                    }
                }
                s / 16.0
            })
            .collect();
        Small { w, h, px }
    }

    /// Bilinear sample at full-size pixel coordinates.
    fn at(&self, x: f64, y: f64) -> Option<f32> {
        let (x, y) = ((x + 0.5) / 4.0 - 0.5, (y + 0.5) / 4.0 - 0.5);
        if x < 0.0 || y < 0.0 || x >= (self.w - 1) as f64 || y >= (self.h - 1) as f64 {
            return None;
        }
        let (x0, y0) = (x as usize, y as usize);
        let (fx, fy) = ((x - x0 as f64) as f32, (y - y0 as f64) as f32);
        let p = |x: usize, y: usize| self.px[y * self.w + x];
        let top = p(x0, y0) * (1.0 - fx) + p(x0 + 1, y0) * fx;
        let bot = p(x0, y0 + 1) * (1.0 - fx) + p(x0 + 1, y0 + 1) * fx;
        Some(top * (1.0 - fy) + bot * fy)
    }
}

/// What the seam measurement found.
#[derive(Debug, Clone)]
pub struct Seam {
    /// Inverse distance (1/m) per bin around the seam, smoothed; 0 = far away.
    pub inv: Vec<f64>,
    /// Brightness gains for the two lenses (their product is 1).
    pub gains: [f64; 2],
}

impl Seam {
    /// Inverse distance at a seam angle, interpolated between bins.
    fn at(&self, phi: f64) -> f64 {
        let n = self.inv.len();
        let x = phi / std::f64::consts::TAU * n as f64 - 0.5;
        let i = x.floor();
        let f = x - i;
        let a = self.inv[(i as isize).rem_euclid(n as isize) as usize];
        let b = self.inv[((i as isize) + 1).rem_euclid(n as isize) as usize];
        a * (1.0 - f) + b * f
    }

    /// Typical distance at the seam (metres; infinite when it is all far away).
    pub fn median_distance(&self) -> f64 {
        let mut v = self.inv.clone();
        v.sort_by(f64::total_cmp);
        let m = v[v.len() / 2];
        if m > 0.0 {
            1.0 / m
        } else {
            f64::INFINITY
        }
    }
}

/// Measures, around the seam, how far away the scene is and how bright each lens is.
pub fn measure_seam(src: &RgbImage, rig: &Rig) -> Seam {
    let small = Small::new(src);
    let thetas: Vec<f64> = (0..25)
        .map(|i| (84.0 + i as f64 * 0.5).to_radians())
        .collect();
    let dphis: Vec<f64> = (0..17)
        .map(|i| (-4.0 + i as f64 * 0.5).to_radians())
        .collect();
    let invs: Vec<f64> = (0..INV_STEPS)
        .map(|i| i as f64 * INV_MAX / (INV_STEPS - 1) as f64)
        .collect();
    // Per bin: (best inverse distance, confidence, brightness sums of both lenses).
    let bins: Vec<(f64, f64, f64, f64)> = (0..SEAM_BINS)
        .into_par_iter()
        .map(|b| {
            let phi = (b as f64 + 0.5) / SEAM_BINS as f64 * std::f64::consts::TAU;
            let points: Vec<Vec3> = dphis
                .iter()
                .flat_map(|dp| thetas.iter().map(move |t| (*t, phi + dp)))
                .map(|(t, p)| rig.around(t, p))
                .collect();
            let mut errs = Vec::with_capacity(invs.len());
            let mut sums = vec![(0.0, 0.0); invs.len()];
            for (k, &inv) in invs.iter().enumerate() {
                let mut pairs = Vec::with_capacity(points.len());
                for &p in &points {
                    let (Some(a), Some(b)) =
                        (rig.lenses[0].project(p, inv), rig.lenses[1].project(p, inv))
                    else {
                        continue;
                    };
                    if let (Some(s0), Some(s1)) = (small.at(a.0, a.1), small.at(b.0, b.1)) {
                        pairs.push((s0 as f64, s1 as f64));
                    }
                }
                if pairs.len() * 10 < points.len() * 6 {
                    errs.push(f64::INFINITY);
                    continue;
                }
                let n = pairs.len() as f64;
                let (m0, m1) = pairs
                    .iter()
                    .fold((0.0, 0.0), |(a, b), (x, y)| (a + x / n, b + y / n));
                sums[k] = (m0, m1);
                errs.push(
                    pairs
                        .iter()
                        .map(|(x, y)| ((x - m0) - (y - m1)).abs())
                        .sum::<f64>()
                        / n,
                );
            }
            let (best, emin) =
                errs.iter().enumerate().fold(
                    (0, f64::INFINITY),
                    |b, (i, &e)| if e < b.1 { (i, e) } else { b },
                );
            if !emin.is_finite() {
                return (0.0, 0.0, 0.0, 0.0);
            }
            let mut sorted: Vec<f64> = errs.iter().copied().filter(|e| e.is_finite()).collect();
            sorted.sort_by(f64::total_cmp);
            let conf = (sorted[sorted.len() / 2] - emin) / (emin + 1.0);
            (invs[best], conf, sums[best].0, sums[best].1)
        })
        .collect();
    // Weighted median over neighbouring bins: textureless bins follow their neighbours.
    let inv = (0..SEAM_BINS)
        .map(|j| {
            let mut v: Vec<(f64, f64)> = (-7isize..=7)
                .map(|o| {
                    let b = bins[(j as isize + o).rem_euclid(SEAM_BINS as isize) as usize];
                    (b.0, b.1.max(0.0) + 1e-3)
                })
                .collect();
            v.sort_by(|a, b| a.0.total_cmp(&b.0));
            let half = v.iter().map(|x| x.1).sum::<f64>() / 2.0;
            let mut acc = 0.0;
            v.iter()
                .find(|x| {
                    acc += x.1;
                    acc >= half
                })
                .map(|x| x.0)
                .unwrap_or(0.0)
        })
        .collect();
    let (s0, s1) = bins.iter().fold((0.0, 0.0), |a, b| (a.0 + b.2, a.1 + b.3));
    let gains = if s0 > 0.0 && s1 > 0.0 {
        let g = (s1 / s0).sqrt().clamp(0.8, 1.25);
        [g, 1.0 / g]
    } else {
        [1.0, 1.0]
    };
    Seam { inv, gains }
}

/// Unit rig direction for an output pixel. The panorama's centre faces the way Insta360
/// Studio's exports do (the first lens is behind it).
fn out_dir(col: f64, row: f64, w: f64, h: f64) -> Vec3 {
    let yaw = (col + 0.5) / w * std::f64::consts::TAU;
    let pitch = std::f64::consts::FRAC_PI_2 - (row + 0.5) / h * std::f64::consts::PI;
    [
        pitch.cos() * yaw.sin(),
        -pitch.sin(),
        pitch.cos() * yaw.cos(),
    ]
}

/// Stitches a calibrated dual-fisheye image into an equirectangular panorama `width`
/// wide. Reports rows done; stops with `Cancelled` when asked.
pub fn stitch(
    src: &RgbImage,
    rig: &Rig,
    seam: &Seam,
    width: u32,
    cancel: &AtomicBool,
    progress: &(dyn Fn(u64, u64) + Sync),
) -> Result<RgbImage> {
    let w = width.max(16);
    let h = w / 2;
    let done = AtomicU64::new(0);
    let (fade0, fade1) = PARALLAX_FADE_DEG;
    let mut out = RgbImage::new(w, h);
    out.par_chunks_mut(w as usize * 3)
        .enumerate()
        .try_for_each(|(row, line)| {
            if cancel.load(Ordering::Relaxed) {
                return Err(MediaError::Cancelled);
            }
            for col in 0..w as usize {
                let p = out_dir(col as f64, row as f64, w as f64, h as f64);
                let off = (dot(p, rig.axis).clamp(-1.0, 1.0).acos().to_degrees() - 90.0).abs();
                let fade = (1.0 - (off - fade0) / (fade1 - fade0)).clamp(0.0, 1.0);
                let inv = if fade > 0.0 {
                    seam.at(rig.seam_angle(p)) * fade
                } else {
                    0.0
                };
                let a = rig.lenses[0].project(p, inv);
                let b = rig.lenses[1].project(p, inv);
                let w0 = match (a, b) {
                    (Some(a), Some(b)) => {
                        let t =
                            (0.5 + (b.2 - a.2).to_degrees() / (2.0 * BLEND_DEG)).clamp(0.0, 1.0);
                        t * t * (3.0 - 2.0 * t)
                    }
                    (Some(_), None) => 1.0,
                    (None, Some(_)) => 0.0,
                    (None, None) => continue,
                };
                let mut acc = [0.0; 3];
                let mut total = 0.0;
                for (i, hit, wgt) in [(0, a, w0), (1, b, 1.0 - w0)] {
                    if wgt <= 0.0 {
                        continue;
                    }
                    let Some((x, y, _)) = hit else { continue };
                    let Some(c) = crate::stitch::sample(src, x + 0.5, y + 0.5) else {
                        continue;
                    };
                    for k in 0..3 {
                        acc[k] += c[k] * seam.gains[i] * wgt;
                    }
                    total += wgt;
                }
                if total > 0.0 {
                    for k in 0..3 {
                        line[col * 3 + k] = (acc[k] / total).round().clamp(0.0, 255.0) as u8;
                    }
                }
            }
            let n = done.fetch_add(1, Ordering::Relaxed) + 1;
            if n.is_multiple_of(64) || n == h as u64 {
                progress(n, h as u64);
            }
            Ok(())
        })?;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::insp;

    fn x5_rig(height: u32) -> Rig {
        let (lenses, lens_size) = insp::parse_offset_v6(insp::tests::X5_V6).unwrap();
        let cal = Calibration {
            model: "Insta360 X5".into(),
            lenses,
            lens_size,
            crop: None,
            guard: 0,
        };
        Rig::from_calibration(&cal, height * 2, height).unwrap()
    }

    /// A textured panorama with detail at several scales.
    fn panorama(w: u32) -> RgbImage {
        let h = w / 2;
        RgbImage::from_fn(w, h, |x, y| {
            let yaw = (x as f64 + 0.5) / w as f64 * std::f64::consts::TAU;
            let pitch = (y as f64 + 0.5) / h as f64 * std::f64::consts::PI;
            let r = 128.0 + 90.0 * (7.0 * yaw).sin() * pitch.sin();
            let g = 128.0 + 90.0 * (9.0 * pitch + 2.0 * yaw).cos();
            let b = 128.0 + 80.0 * (13.0 * yaw - 5.0 * pitch).sin();
            image::Rgb([r as u8, g as u8, b as u8])
        })
    }

    /// What the camera would record of `pano` (everything far away).
    fn shoot(pano: &RgbImage, rig: &Rig, height: u32) -> RgbImage {
        let w = pano.width() as f64;
        RgbImage::from_fn(height * 2, height, |x, y| {
            let lens = &rig.lenses[(x / height) as usize];
            let Some(p) = lens.unproject(x as f64, y as f64) else {
                return image::Rgb([0, 0, 0]);
            };
            // Back to the output's yaw convention (see out_dir).
            let yaw = p[0].atan2(p[2]).rem_euclid(std::f64::consts::TAU);
            let pitch = (-p[1]).clamp(-1.0, 1.0).asin();
            let col = yaw / std::f64::consts::TAU * w;
            let row = (std::f64::consts::FRAC_PI_2 - pitch) / std::f64::consts::PI * (w / 2.0);
            let c = crate::stitch::sample(pano, col, row).unwrap_or([0.0; 3]);
            image::Rgb(c.map(|v| v.round() as u8))
        })
    }

    #[test]
    fn projection_round_trips_through_the_lens_model() {
        let rig = x5_rig(1000);
        let mut n = 0;
        for lens in &rig.lenses {
            for (x, y) in [
                (500.0, 500.0),
                (120.0, 480.0),
                (880.0, 150.0),
                (500.0, 960.0),
            ] {
                let x = x + if std::ptr::eq(lens, &rig.lenses[1]) {
                    1000.0
                } else {
                    0.0
                };
                let Some(p) = lens.unproject(x, y) else {
                    continue;
                };
                let (u, v, _) = lens.project(p, 0.0).unwrap();
                assert!(
                    (u - x).abs() < 1e-3 && (v - y).abs() < 1e-3,
                    "{x},{y} -> {u},{v}"
                );
                n += 1;
            }
        }
        assert!(n >= 6);
        // The lenses look opposite ways, and their centres are ~32 mm apart.
        let a = apply(&transpose(&rig.lenses[0].rot), [0.0, 0.0, 1.0]);
        let b = apply(&transpose(&rig.lenses[1].rot), [0.0, 0.0, 1.0]);
        assert!(dot(a, b) < -0.999);
        let d: f64 = (0..3)
            .map(|k| (rig.lenses[0].centre[k] - rig.lenses[1].centre[k]).powi(2))
            .sum::<f64>()
            .sqrt();
        assert!((d - 0.0317).abs() < 0.001, "{d}");
    }

    #[test]
    fn stitches_a_shot_back_into_the_panorama() {
        let pano = panorama(2048);
        let rig = x5_rig(1024);
        let shot = shoot(&pano, &rig, 1024);
        let seam = measure_seam(&shot, &rig);
        // Everything in the scene is far away, and both lenses are equally bright.
        assert!(seam.median_distance() > 5.0, "{}", seam.median_distance());
        assert!((seam.gains[0] - 1.0).abs() < 0.02, "{:?}", seam.gains);
        let out = stitch(
            &shot,
            &rig,
            &seam,
            2048,
            &AtomicBool::new(false),
            &|_, _| {},
        )
        .unwrap();
        // Compare away from the poles (one pixel there spans many degrees).
        let (w, h) = (2048usize, 1024usize);
        let (mut err, mut n) = (0.0, 0.0);
        for y in h / 8..h * 7 / 8 {
            for x in 0..w {
                let a = out.get_pixel(x as u32, y as u32).0;
                let b = pano.get_pixel(x as u32, y as u32).0;
                err += (0..3)
                    .map(|k| (a[k] as f64 - b[k] as f64).abs())
                    .sum::<f64>()
                    / 3.0;
                n += 1.0;
            }
        }
        assert!(err / n < 3.0, "mean error {}", err / n);
    }

    #[test]
    fn stops_when_cancelled() {
        let rig = x5_rig(256);
        let shot = RgbImage::new(512, 256);
        let seam = measure_seam(&shot, &rig);
        let r = stitch(&shot, &rig, &seam, 512, &AtomicBool::new(true), &|_, _| {});
        assert!(matches!(r, Err(MediaError::Cancelled)));
    }

    /// Against Insta360 Studio's own exports of real X5 shots. The samples are not in
    /// the repository (ADR 0028); point EVX_INSP_SAMPLES at a folder of `<name>.insp` +
    /// `<name>.jpg` pairs and run:
    /// cargo test --release -p evx-media matches_insta360_exports -- --ignored --nocapture
    #[test]
    #[ignore]
    fn matches_insta360_exports() {
        let dir = std::env::var("EVX_INSP_SAMPLES").expect("EVX_INSP_SAMPLES");
        let mut checked = 0;
        for e in std::fs::read_dir(dir).unwrap() {
            let p = e.unwrap().path();
            if p.extension().and_then(|x| x.to_str()) != Some("insp") {
                continue;
            }
            let export = p.with_extension("jpg");
            let cal = insp::read_calibration(&p).unwrap();
            let src = image::ImageReader::open(&p)
                .unwrap()
                .with_guessed_format()
                .unwrap()
                .decode()
                .unwrap()
                .to_rgb8();
            let rig = Rig::from_calibration(&cal, src.width(), src.height()).unwrap();
            let t = std::time::Instant::now();
            let seam = measure_seam(&src, &rig);
            let out = stitch(
                &src,
                &rig,
                &seam,
                src.width(),
                &AtomicBool::new(false),
                &|_, _| {},
            )
            .unwrap();
            let secs = t.elapsed().as_secs_f64();
            let w = 2976;
            let small = |i: &RgbImage| {
                image::imageops::resize(i, w, w / 2, image::imageops::FilterType::Triangle)
            };
            let (a, b) = (small(&out), small(&image::open(&export).unwrap().to_rgb8()));
            let luma = |c: [f64; 3]| 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
            let ours: Vec<(Vec3, f64, f64)> = (w / 12..w / 2 * 5 / 6)
                .step_by(2)
                .flat_map(|y| (0..w).step_by(2).map(move |x| (x, y)))
                .map(|(x, y)| {
                    let p = out_dir(x as f64, y as f64, w as f64, (w / 2) as f64);
                    let off = (dot(p, rig.axis).clamp(-1.0, 1.0).acos().to_degrees() - 90.0).abs();
                    (p, luma(a.get_pixel(x, y).0.map(f64::from)), off)
                })
                .collect();
            // Insta360's output frame differs from ours by a small fixed turn (a convention,
            // not stitching): find it, then compare. Errors by distance from the seam.
            let compare = |ang: [f64; 3], every: usize| {
                let r = mul(
                    &mul(&rot_y(ang[0].to_radians()), &rot_x(ang[1].to_radians())),
                    &rot_z(ang[2].to_radians()),
                );
                let mut sums = [(0.0f64, 0.0f64); 4];
                for (p, l, off) in ours.iter().step_by(every) {
                    let q = apply(&r, *p);
                    let yaw = q[0].atan2(q[2]).rem_euclid(std::f64::consts::TAU);
                    let col = yaw / std::f64::consts::TAU * w as f64;
                    let row = (std::f64::consts::FRAC_PI_2 + q[1].clamp(-1.0, 1.0).asin())
                        / std::f64::consts::PI
                        * (w / 2) as f64;
                    let Some(c) = crate::stitch::sample(&b, col, row) else {
                        continue;
                    };
                    let e = (l - luma(c)).abs();
                    let zone = if *off < 2.0 {
                        1
                    } else if *off < 12.0 {
                        2
                    } else {
                        3
                    };
                    for z in [0, zone] {
                        sums[z].0 += e;
                        sums[z].1 += 1.0;
                    }
                }
                sums.map(|(s, n)| s / n.max(1.0))
            };
            let mut ang = [0.0; 3];
            let mut best = compare(ang, 5)[0];
            for step in [0.4, 0.1, 0.025] {
                let mut improved = true;
                while improved {
                    improved = false;
                    for k in 0..3 {
                        for d in [-step, step] {
                            let mut t = ang;
                            t[k] += d;
                            let e = compare(t, 5)[0];
                            if e < best {
                                (best, ang, improved) = (e, t, true);
                            }
                        }
                    }
                }
            }
            let [mae, at_seam, handover, rest] = compare(ang, 1);
            println!(
                "{}: {}x{} in {secs:.1}s, seam ~{:.2} m, gains {:.3}/{:.3}, frame turn yaw {:.2}° pitch {:.2}° roll {:.2}°, \
                 mean difference {mae:.2} levels (seam {at_seam:.2}, 2-12° from it {handover:.2}, elsewhere {rest:.2})",
                p.file_name().unwrap().to_string_lossy(),
                out.width(),
                out.height(),
                seam.median_distance(),
                seam.gains[0],
                seam.gains[1],
                ang[0],
                ang[1],
                ang[2],
            );
            assert!(mae < 4.0 && at_seam < 8.0 && handover < 8.0);
            checked += 1;
        }
        assert!(checked > 0, "no .insp files with exports found");
    }
}
