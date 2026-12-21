// Camera sizing calculations. Pure functions, no DOM: used by the browser and by tests/calc.test.mjs.
// Formulas depend on the camera category only, never on the brand.
// Units: mm, mm/s, µs, µm (as named), kHz.

export const FALLBACK_SETTINGS = {
  px_per_feature: 3,
  ppm: { "2d": { min: 2, good: 3 }, "1d": { min: 1.5, good: 2 } },
  reads_per_pass_min: 3,
  blur_px_max: 1,
  lens_focal_lengths_mm: [4, 6, 8, 12, 16, 25, 35, 50, 75, 100],
};

/** Which camera categories answer each application. */
export const APPS = {
  "2d": { label: "2D inspection / measurement", cats: ["area", "smart"] },
  code: { label: "Code reading", cats: ["code-reader", "smart", "area"] },
  line: { label: "Continuous web (line scan)", cats: ["line"] },
  "3d": { label: "3D height / volume", cats: ["3d-profiler", "3d-area"] },
};

// ---------- basic formulas ----------
/** Pixels needed across a FOV so the smallest feature spans pxPerFeature pixels. */
export const requiredPixels = (fovMm, featureMm, pxPerFeature) => Math.ceil(fovMm / (featureMm / pxPerFeature));
/** Object pixel size (mm/px). */
export const objectPixel = (fovMm, pixels) => fovMm / pixels;
/** Approximate focal length (thin-lens estimate, ignores lens principal planes). */
export const focalLength = (sensorMm, wdMm, fovMm) => (sensorMm * wdMm) / fovMm;
export const nearestLens = (f, list) => list.reduce((a, b) => (Math.abs(b - f) < Math.abs(a - f) ? b : a));
/** Line rate (kHz) for square pixels on a moving web. */
export const lineRateKhz = (speedMmS, objPxMm) => speedMmS / objPxMm / 1000;
/** Motion blur in pixels during one exposure. */
export const blurPx = (speedMmS, exposureUs, objPxMm) => (speedMmS * exposureUs * 1e-6) / objPxMm;
/** Longest exposure (µs) that keeps blur at or under maxBlurPx. */
export const maxExposureUs = (speedMmS, objPxMm, maxBlurPx) => ((maxBlurPx * objPxMm) / speedMmS) * 1e6;
/** Pixels per code module (2D) or per narrow bar (1D). */
export const ppm = (moduleMm, objPxMm) => moduleMm / objPxMm;
/** How many frames see the whole code while it crosses the FOV. */
export const readsPerPass = (fovAlongMm, codeLenMm, speedMmS, fps) => ((fovAlongMm - codeLenMm) / speedMmS) * fps;

export const lerp = (a, b, t) => a + (b - a) * t;
/** Value of a [near, far] or [constant] spec at position t (0 = near end, 1 = far end). */
export const at = (arr, t) => (!arr ? null : arr.length === 1 ? arr[0] : lerp(arr[0], arr[1], t));
const clamp01 = (t) => Math.max(0, Math.min(1, t));
const fmt = (v, d = 2) => (v == null || !Number.isFinite(v) ? "–" : Number(v.toFixed(d)).toLocaleString("en-US", { maximumFractionDigits: d }));

// ---------- evaluation ----------
// A check: { key, label, level: "pass"|"fail"|"warn"|"unknown", value, need, note }
const chk = (key, label, ok, value, need, note) => ({ key, label, level: ok === null ? "unknown" : ok ? "pass" : "fail", value, need, note });
const warn = (key, label, value, note) => ({ key, label, level: "warn", value, need: "", note });
const ORDER = { pass: 0, warn: 1, unknown: 2, fail: 3 };

function overall(checks) {
  if (checks.some((c) => c.level === "fail")) return "fail";
  if (checks.some((c) => c.level === "unknown")) return "unknown";
  if (checks.some((c) => c.level === "warn")) return "warn";
  return "pass";
}

/**
 * Evaluate one camera against a requirement.
 * req: { app, fov_w, fov_h, feature, ppf, wd, speed, exposure_us, code_type, module, code_len, height, z_step }
 * Returns { status, checks, derived }.
 */
export function evaluate(cam, req, S = FALLBACK_SETTINGS) {
  const r = { ppf: S.px_per_feature, ...req };
  let out;
  if (cam.category === "line") out = evalLine(cam, r, S);
  else if (cam.category === "3d-profiler" || cam.category === "3d-area") out = eval3d(cam, r, S);
  else out = evalArea(cam, r, S);
  return { ...out, status: overall(out.checks) };
}

function evalArea(c, r, S) {
  const checks = [], d = {};
  if (!c.res_h_px || !c.res_v_px) {
    checks.push(chk("data", "Sensor data", null, "missing", "", "Resolution not published."));
    return { checks, derived: d };
  }
  const fovH = r.fov_h > 0 ? r.fov_h : (r.fov_w * c.res_v_px) / c.res_h_px;
  // The limiting axis sets the object pixel; the other axis then sees more than asked.
  d.objPx = Math.max(r.fov_w / c.res_h_px, fovH / c.res_v_px);
  d.fov = [d.objPx * c.res_h_px, d.objPx * c.res_v_px];
  // Pixel size is only needed for sensor size and the lens estimate. Smart sensors and code readers
  // with built-in optics often don't publish it; every pixel-count check still works without it.
  if (c.pixel_um) d.sensor = [(c.res_h_px * c.pixel_um) / 1000, (c.res_v_px * c.pixel_um) / 1000];
  if (d.sensor && r.wd > 0) {
    d.focal = focalLength(d.sensor[0], r.wd, d.fov[0]);
    d.lens = nearestLens(d.focal, S.lens_focal_lengths_mm);
  }
  if (r.app === "code") {
    const t = S.ppm[r.code_type === "1d" ? "1d" : "2d"];
    d.ppm = ppm(r.module, d.objPx);
    checks.push(chk("ppm", r.code_type === "1d" ? "Pixels per narrow bar" : "Pixels per module", d.ppm >= t.min,
      fmt(d.ppm, 1), `≥ ${t.min} (good ≥ ${t.good})`, d.ppm >= t.min && d.ppm < t.good ? "Readable, but little margin." : ""));
  } else if (r.feature > 0) {
    d.smallest = d.objPx * r.ppf;
    d.reqPx = [requiredPixels(r.fov_w, r.feature, r.ppf), requiredPixels(fovH, r.feature, r.ppf)];
    checks.push(chk("res", "Smallest feature", d.smallest <= r.feature + 1e-9, `${fmt(d.smallest, 3)} mm`, `≤ ${fmt(r.feature, 3)} mm`,
      `${r.ppf} px across the feature. Needs ${d.reqPx[0]} × ${d.reqPx[1]} px.`));
  }
  if (r.speed > 0) {
    d.maxExp = maxExposureUs(r.speed, d.objPx, S.blur_px_max);
    if (r.exposure_us > 0) {
      d.blur = blurPx(r.speed, r.exposure_us, d.objPx);
      checks.push(chk("blur", "Motion blur", d.blur <= S.blur_px_max + 1e-9, `${fmt(d.blur, 2)} px`, `≤ ${S.blur_px_max} px`, `Max exposure ${fmt(d.maxExp, 0)} µs.`));
    }
    if (c.shutter === "rolling") checks.push(warn("shutter", "Rolling shutter", "rolling", "Moving parts will skew. Prefer global shutter or strobe lighting."));
    if (r.app === "code") {
      if (!c.fps_max) checks.push(chk("reads", "Reads per pass", null, "–", `≥ ${S.reads_per_pass_min}`, "Frame rate not published."));
      else {
        d.reads = readsPerPass(d.fov[1], r.code_len, r.speed, c.fps_max);
        // Round down for display so 2.99 never shows as "3" next to a fail.
        checks.push(chk("reads", "Reads per pass", d.reads >= S.reads_per_pass_min, fmt(Math.floor(d.reads * 10) / 10, 1), `≥ ${S.reads_per_pass_min}`,
          `Assumes travel along the short image axis (${fmt(d.fov[1], 0)} mm) at ${fmt(c.fps_max, 0)} fps.`));
      }
    }
  }
  return { checks, derived: d };
}

function evalLine(c, r, S) {
  const checks = [], d = {};
  if (!c.res_h_px || !c.pixel_um) {
    checks.push(chk("data", "Sensor data", null, "missing", "", "Line length or pixel size not published."));
    return { checks, derived: d };
  }
  d.objPx = objectPixel(r.fov_w, c.res_h_px);
  d.fov = [r.fov_w];
  d.sensor = [(c.res_h_px * c.pixel_um) / 1000];
  if (r.wd > 0) { d.focal = focalLength(d.sensor[0], r.wd, r.fov_w); d.lens = nearestLens(d.focal, S.lens_focal_lengths_mm); }
  if (r.feature > 0) {
    d.smallest = d.objPx * r.ppf;
    d.reqPx = [requiredPixels(r.fov_w, r.feature, r.ppf)];
    checks.push(chk("res", "Smallest feature", d.smallest <= r.feature + 1e-9, `${fmt(d.smallest, 3)} mm`, `≤ ${fmt(r.feature, 3)} mm`, `${r.ppf} px across the feature. Needs ${d.reqPx[0]} px.`));
  }
  if (r.speed > 0) {
    d.lineRate = lineRateKhz(r.speed, d.objPx);
    d.linePeriodUs = 1000 / d.lineRate;
    checks.push(chk("rate", "Line rate", d.lineRate <= c.line_rate_khz + 1e-9, `${fmt(d.lineRate, 1)} kHz`, `≤ ${fmt(c.line_rate_khz, 1)} kHz`,
      `Square pixels: one line every ${fmt(d.objPx, 3)} mm of travel (${fmt(d.linePeriodUs, 1)} µs per line).`));
  } else {
    checks.push(warn("rate", "Line rate", "–", "Line scan needs the part or web to move. Enter a speed."));
  }
  return { checks, derived: d };
}

/** FOV [w] or [w, l] at position t in the measurement range. */
const fovAt = (c, t) => c.fov_near_mm.map((n, i) => lerp(n, c.fov_far_mm[i] ?? n, t));

/** Position t (0..1) where the FOV first covers the part, or Infinity if never. */
function tToFit(c, w, l) {
  const tFor = (need, i) => {
    const n = c.fov_near_mm[i], f = c.fov_far_mm[i] ?? n;
    if (need <= n) return 0;
    if (f <= n) return Infinity;
    const t = (need - n) / (f - n);
    return t <= 1 ? t : Infinity;
  };
  if (c.fov_near_mm.length === 1) return tFor(w, 0);
  const a = Math.max(tFor(w, 0), tFor(l || 0, 1));
  const b = Math.max(tFor(l || 0, 0), tFor(w, 1)); // part rotated 90°
  return Math.min(a, b);
}

function eval3d(c, r, S) {
  const checks = [], d = {};
  const h = r.height > 0 ? r.height : 0;
  const isArea = c.category === "3d-area";
  const l = isArea ? (r.fov_h > 0 ? r.fov_h : 0) : 0;
  // Distance from the sensor to the top of the part. Auto: closest distance where the part fits (best resolution).
  if (r.wd > 0) { d.top = r.wd; d.auto = false; }
  else {
    const t = tToFit(c, r.fov_w, l);
    d.top = c.clearance_mm + (Number.isFinite(t) ? t : 0) * c.range_mm;
    d.auto = true;
  }
  d.bottom = d.top + h;
  d.range = [c.clearance_mm, c.clearance_mm + c.range_mm];
  d.t0 = (d.top - c.clearance_mm) / c.range_mm;
  d.t1 = (d.bottom - c.clearance_mm) / c.range_mm;
  const inRange = d.top >= d.range[0] - 1e-9 && d.bottom <= d.range[1] + 1e-9;
  checks.push(chk("range", "Part inside working range", inRange, `${fmt(d.top, 1)} – ${fmt(d.bottom, 1)} mm`, `${fmt(d.range[0], 1)} – ${fmt(d.range[1], 1)} mm`,
    d.auto ? "Distance chosen automatically: closest position where the part fits." : ""));
  const t0 = clamp01(d.t0), t1 = clamp01(d.t1);
  d.fovTop = fovAt(c, t0);
  const fits = isArea
    ? (r.fov_w <= d.fovTop[0] + 1e-9 && l <= (d.fovTop[1] ?? Infinity) + 1e-9) || (l <= d.fovTop[0] + 1e-9 && r.fov_w <= (d.fovTop[1] ?? Infinity) + 1e-9)
    : r.fov_w <= d.fovTop[0] + 1e-9;
  checks.push(chk("fov", "Part fits the FOV", fits, `${d.fovTop.map((x) => fmt(x, 0)).join(" × ")} mm`, isArea ? `≥ ${fmt(r.fov_w, 0)} × ${fmt(l, 0)} mm` : `≥ ${fmt(r.fov_w, 0)} mm`, "FOV at the top of the part (narrowest point)."));

  // XY resolution at the bottom of the part (worst case).
  d.xy = at(c.res_x_um, t1);
  let xyNote = "Worst case, at the bottom of the part.";
  if (d.xy == null && isArea && c.res_h_px) { d.xy = (fovAt(c, t1)[0] / c.res_h_px) * 1000; xyNote = "Estimated as FOV ÷ image pixels (not published)."; }
  if (r.feature > 0) {
    checks.push(d.xy == null ? chk("xy", "XY resolution", null, "–", "", "Not published.")
      : chk("xy", "XY resolution", (d.xy * r.ppf) / 1000 <= r.feature + 1e-9, `${fmt(d.xy, 1)} µm`, `≤ ${fmt((r.feature * 1000) / r.ppf, 1)} µm`, `${xyNote} ${r.ppf} points across the feature.`));
  }
  // Z: resolution if published, otherwise repeatability.
  d.z = at(c.res_z_um, t1);
  d.zKind = "resolution";
  if (d.z == null && c.z_repeat_um != null) { d.z = c.z_repeat_um; d.zKind = "repeatability"; }
  if (r.z_step > 0) {
    checks.push(d.z == null ? chk("z", "Z resolution", null, "–", "", "Not published.")
      : chk("z", d.zKind === "resolution" ? "Z resolution" : "Z repeatability", d.z <= r.z_step + 1e-9, `${fmt(d.z, 1)} µm`, `≤ ${fmt(r.z_step, 1)} µm`,
        d.zKind === "repeatability" ? "Only repeatability is published (measured under the vendor's test conditions)." : "Worst case, at the bottom of the part."));
  }
  // Speed.
  if (c.category === "3d-profiler") {
    if (r.speed > 0) {
      const spacingMm = d.xy != null ? d.xy / 1000 : r.feature > 0 ? r.feature / r.ppf : null;
      if (spacingMm == null || !c.line_rate_khz) checks.push(chk("rate", "Scan rate", null, "–", "", "Scan rate or spacing unknown."));
      else {
        d.spacing = spacingMm;
        d.scanRate = lineRateKhz(r.speed, spacingMm);
        checks.push(chk("rate", "Scan rate", d.scanRate <= c.line_rate_khz + 1e-9, `${fmt(d.scanRate, 2)} kHz`, `≤ ${fmt(c.line_rate_khz, 2)} kHz`,
          `Profiles every ${fmt(spacingMm * 1000, 1)} µm of travel (same as X). Limit is the full-range rate; reducing the range allows more.`));
      }
    } else checks.push(warn("rate", "Scan rate", "–", "A profiler builds 3D by moving the part or sensor. Enter a speed."));
  } else if (r.speed > 0) {
    checks.push(warn("motion", "Moving part", `${fmt(r.speed, 0)} mm/s`, "Snapshot 3D cameras need the part to stay still during capture."));
  }
  return { checks, derived: d };
}

/** Evaluate and rank a list of cameras. Passing first; within a group, the smallest camera that does the job. */
export function rank(cams, req, S = FALLBACK_SETTINGS) {
  // 2D: fewest pixels first (usually the cheapest that works). 3D: best Z first.
  const size = (c) => (c.category.startsWith("3d") ? c.res_z_um?.[0] ?? c.z_repeat_um ?? 1e6 : (c.res_h_px || 0) * (c.res_v_px || 1));
  return cams
    .map((cam) => ({ cam, ...evaluate(cam, req, S) }))
    .sort((a, b) => ORDER[a.status] - ORDER[b.status]
      || a.checks.filter((x) => x.level === "fail").length - b.checks.filter((x) => x.level === "fail").length
      || size(a.cam) - size(b.cam));
}

/** Plain-language formulas shown in the collapsible panel. */
export const FORMULAS = {
  area: [
    ["Object pixel", "mm/px = max(FOV width ÷ H pixels, FOV height ÷ V pixels)"],
    ["Pixels needed", "FOV ÷ (smallest feature ÷ px per feature)"],
    ["Focal length (approx.)", "f ≈ sensor width × WD ÷ FOV width"],
    ["Motion blur", "blur px = speed × exposure ÷ object pixel (keep ≤ 1)"],
    ["Code reading", "PPM = module size ÷ object pixel; reads per pass = (FOV along travel − code length) ÷ speed × fps"],
  ],
  line: [
    ["Object pixel", "mm/px = web width ÷ line pixels"],
    ["Line rate (square pixels)", "kHz = speed ÷ object pixel ÷ 1000"],
    ["Focal length (approx.)", "f ≈ sensor line length × WD ÷ web width"],
  ],
  "3d": [
    ["Position in range", "t = (distance − clearance) ÷ measurement range"],
    ["Value at depth", "X(t) = X near + (X far − X near) × t, for FOV and resolution"],
    ["Checks", "part top ≥ clearance; part bottom ≤ clearance + range; part fits FOV at its top; worst XY/Z at its bottom"],
    ["Profiler scan rate", "kHz = speed ÷ profile spacing ÷ 1000"],
  ],
};
export const formulasFor = (cat) => (cat === "line" ? FORMULAS.line : cat.startsWith("3d") ? FORMULAS["3d"] : FORMULAS.area);
