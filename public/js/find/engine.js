// Selection rules for the questionnaire. Pure functions: no page access, tested in tests/find.test.mjs.
// The sizing itself comes from calc.js, so the shortlist and the camera page use the same formulas.
//
// Every rule returns a level:
//   pass     the published value meets the requirement
//   warn     it meets it, with something to check
//   fail     rules the camera out. The only level that removes a camera
//   unknown  no value in our data: "ask the maker". Never removes a camera, never counts as met
//   info     worth knowing, neither met nor missed
import { num, catLabel } from "../util.js";
import { APPS, evaluate as size, requiredPixels, maxExposureUs, lineRateKhz } from "../calc.js";
import { appOf, activeAnswers } from "./questions.js";

export const PX_MEASURE = 5;  // pixels across a detail when measuring (rule of thumb, see the wizard's help text)
export const TIGHT = 0.9;     // using more than 90% of what the camera resolves is flagged
export const OVERSIZE = 6;    // this many times the pixels needed gets a note
export const PICKS = 5;       // first cameras shown, one per brand where they are equally good

const res = (key, label, level, text) => ({ key, label, level, text });
const ASK = "not in our data, ask the maker";

/** The answers as a requirement for calc.js and the camera page. 0 means "not asked". */
export function toReq(a, S) {
  const app = appOf(a);
  if (!app) return null;
  return {
    app, fov_w: a.w ?? 0, fov_h: a.h ?? 0, feature: a.feat ?? 0, ppf: a.task === "measure" ? PX_MEASURE : S.px_per_feature,
    wd: a.wd ?? 0, speed: a.motion === "still" ? 0 : a.v ?? 0, exposure_us: 0,
    code_type: a.codes?.length === 1 && a.codes[0] === "1d" ? "1d" : "2d", module: a.mod ?? 0, code_len: a.clen ?? 0,
    height: a.ht ?? 0, z_step: a.z ?? 0,
  };
}
/** Enough answers for the camera page to repeat the calculation. */
export const canSize = (r) => !!r && r.fov_w > 0 && (r.app === "code" ? r.module > 0 : r.feature > 0);

/** Numbers worked out from the answers alone. null when the answers needed are missing. */
export function derive(a, S) {
  const r = toReq(a, S), out = { req: r, op: null, px: null, mp: null, lineKhz: null, exposureUs: null, fps: null };
  if (a.ppm) out.fps = a.ppm / 60;
  if (!r) return out;
  // Object pixel: how many mm one pixel may cover at most.
  if (r.app === "code") out.op = r.module > 0 ? r.module / S.ppm[r.code_type].min : null;
  else out.op = r.feature > 0 ? r.feature / r.ppf : null;
  if (out.op && r.fov_w > 0 && r.app !== "3d") {
    const across = (mm) => Math.ceil(mm / out.op - 1e-9);
    out.px = r.app === "line" ? [requiredPixels(r.fov_w, r.feature, r.ppf)] : [across(r.fov_w), r.fov_h > 0 ? across(r.fov_h) : null];
    if (out.px[1]) out.mp = (out.px[0] * out.px[1]) / 1e6;
  }
  if (out.op && r.speed > 0) {
    if (r.app === "line" || r.app === "3d") out.lineKhz = lineRateKhz(r.speed, out.op);
    else out.exposureUs = maxExposureUs(r.speed, out.op, S.blur_px_max);
  }
  return out;
}

// ---------- special cameras ----------
// The data has no field for this. Makers state it in the model name, sensor or notes, in these phrases.
const SPECIAL = [
  ["swir", "short-wave infrared (SWIR)", /SWIR|InGaAs|IMX99[0-3]/i],
  ["uv", "ultraviolet (UV)", /\bUV\b|ultraviolet|IMX487/i],
  ["multi", "multispectral", /multispectral|hyperspectral/i],
  ["pol", "polarisation", /polari[sz]ation sensor|polari[sz]ed (mono )?sensor|IMX\d+M[ZY]R/i],
];
const POL_VARIANT = /polari[sz](ation|ed) (version|variant)/i;
/** { kind, name, variant }: what a camera is specially made for, or null. variant = only one version of it is. */
export function specialOf(c) {
  if (c.category !== "area" && c.category !== "line") return null; // elsewhere these words describe the built-in light
  const text = [c.family, c.model, c.sensor_model, c.notes].join(" | ");
  if (POL_VARIANT.test(text)) return { kind: "pol", name: "polarisation", variant: true };
  const hit = SPECIAL.find(([, , re]) => re.test(text));
  return hit ? { kind: hit[0], name: hit[1], variant: false } : null;
}
function specialCheck(c, a) {
  const s = specialOf(c), label = "Light it sees";
  if (a.spec && a.spec !== "none") {
    const name = SPECIAL.find(([k]) => k === a.spec)[1];
    if (s?.kind !== a.spec) return res("spec", label, "fail", `not listed as a ${name} camera`);
    return s.variant ? res("spec", label, "warn", `${name} is a separate version. Order that one`) : res("spec", label, "pass", `made for ${name}`);
  }
  return s && !s.variant ? res("spec", label, "warn", `made for ${s.name}, which this job doesn't ask for`) : null;
}

// ---------- type, sizing ----------
const typeCheck = (c, app) => (app && !APPS[app].cats.includes(c.category) ? res("type", "Camera type", "fail", `${catLabel(c.category)}, not the type for this job`) : null);

function sizeChecks(c, a, r, need, S) {
  if (!r) return [];
  const { checks, derived: d } = size(c, r, S), level = (key) => checks.find((k) => k.key === key)?.level;
  const out = [], mm = (v, n = 3) => `${num(v, n)} mm`;
  if (r.app === "3d") {
    if (r.wd > 0 || r.height > 0) out.push(res("range", "Working range", level("range"), `measures from ${num(d.range[0], 0)} to ${num(d.range[1], 0)} mm away${level("range") === "fail" ? `, your part needs ${num(d.top, 0)} to ${num(d.bottom, 0)} mm` : ""}`));
    if (r.fov_w > 0 || r.fov_h > 0) out.push(res("fov", "Field of view", level("fov"), `${d.fovTop.map((x) => num(x, 0)).join(" × ")} mm at the top of the part`));
    if (r.feature > 0) out.push(d.xy == null ? res("feat", "Smallest detail", "unknown", `resolution ${ASK}`) : detail(level("xy"), (d.xy * r.ppf) / 1000));
    if (r.z_step > 0) out.push(d.z == null ? res("z", "Height step", "unknown", ASK)
      : res("z", "Height step", level("z") === "pass" && d.zKind === "repeatability" ? "warn" : level("z"), `${num(d.z, 1)} µm ${d.zKind}${d.zKind === "repeatability" ? ", measured in the maker's own test" : ""}, ${num(r.z_step, 1)} µm needed`));
    if (r.fov_w > 0 && c.fov_near_mm[0] > r.fov_w * 4) out.push(res("over", "Size", "info", "its field of view is much wider than your part"));
    return out;
  }
  if (r.fov_w > 0 && r.app !== "code" && r.feature > 0 && d.smallest) out.push(detail(level("res"), d.smallest));
  if (r.fov_w > 0 && r.app === "code" && r.module > 0) {
    const t = S.ppm[r.code_type];
    out.push(res("ppm", "Code size", d.ppm < t.min ? "fail" : d.ppm < t.good ? "warn" : "pass", `${num(d.ppm, 1)} pixels per ${r.code_type === "1d" ? "bar" : "square"}, ${t.min} needed and ${t.good} is comfortable`));
  }
  const usable = r.app === "code" && r.module > 0 ? r.module / S.ppm[r.code_type].good : need.op;
  if (r.fov_w > 0 && usable) {
    const times = r.app === "line" ? c.res_h_px / (r.fov_w / usable) : (usable / d.objPx) ** 2;
    if (times > OVERSIZE) out.push(res("over", "Size", "info", `about ${num(times, 0)} times the pixels this job needs. A smaller camera may do`));
  }
  if (r.app === "code" && r.fov_w > 0 && r.speed > 0 && r.code_len > 0) {
    if (d.reads == null) out.push(res("reads", "Reading while moving", "unknown", `frame rate ${ASK}`));
    else out.push(res("reads", "Reading while moving", d.reads >= S.reads_per_pass_min ? "pass" : d.reads >= 1 ? "warn" : "fail", `${num(Math.floor(d.reads * 10) / 10, 1)} pictures of each code as it passes, ${S.reads_per_pass_min} or more is comfortable`));
  }
  if (r.fov_w > 0) out.push(lensCheck(c, r, d));
  return out.filter(Boolean);

  function detail(lvl, smallest) {
    const tight = lvl === "pass" && smallest > r.feature * TIGHT;
    return res("feat", "Smallest detail", tight ? "warn" : lvl, `resolves ${mm(smallest)}, ${mm(r.feature)} needed${tight ? ". Little to spare" : ""}`);
  }
}

function lensCheck(c, r, d) {
  if (/integrated|built.?in/i.test(c.lens_mount ?? "") && !/C-mount/.test(c.lens_mount)) return res("lens", "Lens", "unknown", "built in. Ask the maker which distance gives your picture size");
  if (!d.focal) return null;
  const f = `about ${num(d.focal, 0)} mm focal length`;
  return d.focal < 4 || d.focal > 100 ? res("lens", "Lens", "warn", `${f}, which is unusual. Try another distance`) : res("lens", "Lens", "info", `${f}, nearest common size ${d.lens} mm`);
}

/** Line scan and laser profilers: does the scan rate keep up? */
function rateCheck(c, a, r, need, S) {
  if (!r || !(c.category === "line" || c.category === "3d-profiler")) return null;
  const label = "Scan rate";
  if (a.motion === "still") return res("rate", label, "warn", "builds the picture line by line, so the part or the sensor has to move");
  if (!r.speed) return null;
  if (!c.line_rate_khz) return res("rate", label, "unknown", ASK);
  const { derived: d } = size(c, r, S);
  const own = c.category === "line" ? (r.fov_w > 0 ? d.objPx : null) : d.xy != null ? d.xy / 1000 : null; // spacing equal to its own resolution
  const has = `${num(c.line_rate_khz, 1)} kHz`;
  if (own && lineRateKhz(r.speed, own) <= c.line_rate_khz) return res("rate", label, "pass", `${has} keeps up at full resolution`);
  if (need.lineKhz) return need.lineKhz <= c.line_rate_khz
    ? res("rate", label, own ? "warn" : "pass", own ? `${has} is enough for your detail, but not for its full resolution along the movement` : `${has}, ${num(need.lineKhz, 1)} kHz needed`)
    : res("rate", label, "fail", `${has}, ${num(need.lineKhz, 1)} kHz needed`);
  return own ? res("rate", label, "warn", `${has} can't use its full resolution at this speed`) : null;
}

// ---------- picture taking ----------
function motionCheck(c, a) {
  if (!["area", "smart", "code-reader", "3d-area"].includes(c.category) || !a.motion || a.motion === "still") return null;
  if (c.category === "3d-area") return res("motion", "Moving part", "warn", "most 3D snapshot cameras need the part to stand still for the picture");
  if (c.shutter === "global") return res("motion", "Moving part", "pass", "global shutter, so no skewed pictures");
  if (c.shutter === "rolling") return res("motion", "Moving part", "warn", "rolling shutter skews moving parts. Prefer a global shutter");
  return res("motion", "Moving part", "unknown", "shutter type not in our data. Ask for a global shutter");
}
function paceCheck(c, need) {
  if (need.fps == null || c.category === "line" || c.category === "3d-profiler") return null;
  if (!c.fps_max) return res("ppm-rate", "Pictures per second", "unknown", ASK);
  return res("ppm-rate", "Pictures per second", c.fps_max >= need.fps ? "pass" : "fail", `up to ${num(c.fps_max, 1)}, ${num(need.fps, 1)} needed. Processing time comes on top`);
}
function colourCheck(c, a) {
  if (a.col !== "yes") return null;
  if (!c.mono_color) return res("col", "Colour", "unknown", ASK);
  if (!c.mono_color.includes("color")) return res("col", "Colour", "fail", "black and white only");
  return res("col", "Colour", "pass", c.mono_color.length > 1 ? "order the colour version" : "colour camera");
}

// ---------- codes ----------
const READS = { "1d": /code ?(128|39|93)|\bean\b|\bupc\b|codabar|2 of 5|1D codes/i, dm: /data ?matrix|2D codes/i, qr: /\bqr\b|2D codes/i };
const CODE_NAME = { "1d": "Barcode", dm: "Data Matrix", qr: "QR code" };
function codeChecks(c, a, app) {
  if (app !== "code") return [];
  if (c.category === "area") return [res("soft", "Software", "warn", "sends pictures only. Code reading runs on a PC")];
  const out = (a.codes ?? []).map((k) => {
    if (!c.symbologies) return res(`codes.${k}`, CODE_NAME[k], "unknown", "code list not in our data. Ask if code reading is included");
    return c.symbologies.some((s) => READS[k].test(s)) ? res(`codes.${k}`, CODE_NAME[k], "pass", "on the maker's list") : res(`codes.${k}`, CODE_NAME[k], "unknown", "not on the list we have, ask the maker");
  });
  if (a.mod && c.min_module_mm) out.push(res("min", "Smallest code", c.min_module_mm <= a.mod ? "pass" : "fail", `the maker states ${num(c.min_module_mm, 3)} mm, yours is ${num(a.mod, 3)} mm`));
  return out;
}

// ---------- surroundings, connection ----------
/** IP codes named in the notes, such as "IP65/67" or "IP69K". */
export const ipCodes = (c) => [...(c.notes ?? "").matchAll(/IP ?(\d\dK?(?:\/(?:IP ?)?\d\dK?)*)/g)].flatMap((m) => m[1].match(/\d\d/g));
const IP_OK = {
  splash: (s, w) => s >= 5 && w >= 4,
  jets: (s, w) => s >= 6 && w >= 5,
  washdown: (s, w) => s >= 6 && w === 9,
};
function wetCheck(c, a) {
  if (!a.wet || a.wet === "dry") return null;
  const codes = [...new Set(ipCodes(c))], label = "Protection", list = codes.map((x) => `IP${x}`).join(", ");
  if (!codes.length) return res("wet", label, "unknown", "no rating in our data. Ask, or plan a protective housing");
  return codes.some((x) => IP_OK[a.wet](+x[0], +x[1])) ? res("wet", label, "pass", `${list}. Confirm it covers the lens and cable you order`) : res("wet", label, "warn", `${list}, so plan a protective housing`);
}

function procCheck(c, a, app) {
  if (app !== "2d" && app !== "code") return null;
  const inside = c.category !== "area", label = "Processing";
  if (a.proc === "inside") return inside ? res("proc", label, "pass", "inside the camera") : res("proc", label, "fail", "needs a separate PC");
  if (a.proc === "pc") return inside ? res("proc", label, "fail", "a smart device with its own software") : res("proc", label, "pass", "on your PC, with software of your choice");
  return app === "2d" ? res("proc", label, "info", inside ? "inside the camera" : "needs a PC and vision software") : null;
}

// Copper cable, in metres. USB3 and Camera Link: Teledyne interface comparison (3 m, 10 m). Ethernet: 100 m.
// CoaXPress: 25 to 85 m depending on speed (Quality Magazine), so the lowest is used.
const LINKS = [
  { id: "usb", name: "USB", re: /USB/i, reach: 3 },
  { id: "fast", name: "Ethernet", re: /\b(2\.5|5|10|25|50|100) ?GigE/i, reach: 100 },
  { id: "eth", name: "Ethernet", re: /Ethernet(?!\/IP)|PROFINET|EtherNet\/IP/, reach: 100 },
  { id: "grab", name: "CoaXPress", re: /CoaXPress/i, reach: 25 },
  { id: "grab", name: "Camera Link", re: /Camera Link(?! HS)/i, reach: 10 },
  { id: "grab", name: "Camera Link HS", re: /Camera Link HS/i, reach: null },
];
function linkChecks(c, a) {
  if (!a.link && !a.cab) return [];
  if (!c.interface) return [res("link", "Connection", "unknown", ASK)];
  const has = LINKS.filter((l) => c.interface.some((i) => l.re.test(i)));
  const use = a.link ? has.filter((l) => a.link.includes(l.id)) : has;
  const out = [];
  if (a.link) {
    if (!use.length) return [res("link", "Connection", "fail", `${c.interface.join(", ")} only`)];
    out.push(res("link", "Connection", "pass", c.interface.join(", ")));
  }
  if (a.cab) {
    const best = use.filter((l) => l.reach).sort((x, y) => y.reach - x.reach)[0];
    if (best && best.reach >= a.cab) out.push(res("cab", "Cable", "pass", `${best.name} can cover ${num(a.cab)} m`));
    else if (!best || use.some((l) => !l.reach)) out.push(res("cab", "Cable", "unknown", "ask the maker how long the cable can be"));
    else out.push(res("cab", "Cable", "warn", `a standard ${best.name} cable covers about ${best.reach} m. Ask for an active or fibre cable`));
  }
  return out;
}
function netChecks(c, a) {
  if (!a.net) return [];
  if (c.category === "area" || c.category === "line") return [res("net", "PLC", "info", "the PC talks to the PLC, not the camera")];
  return a.net.map((n) => (c.interface?.includes(n) ? res(`net.${n}`, n, "pass", "supported, may be an option") : res(`net.${n}`, n, "unknown", ASK)));
}

/** All checks for one camera. A camera of the wrong type gets only that one result. */
export function evaluate(c, answers, S, need) {
  const a = activeAnswers(answers), app = appOf(a);
  need ??= derive(a, S);
  const wrong = typeCheck(c, app);
  if (wrong) return [wrong];
  return [
    ...sizeChecks(c, a, need.req, need, S), rateCheck(c, a, need.req, need, S), motionCheck(c, a), paceCheck(c, need),
    ...codeChecks(c, a, app), colourCheck(c, a), app === "2d" || app === "line" || app === "code" || a.spec ? specialCheck(c, a) : null,
    wetCheck(c, a), procCheck(c, a, app), ...linkChecks(c, a), ...netChecks(c, a),
  ].filter(Boolean);
}

/** Smaller comes first: fewest pixels, or for 3D the smallest measuring volume. */
export const sizeOf = (c) => (c.category.startsWith("3d") ? c.fov_far_mm[0] * (c.fov_far_mm[1] ?? c.fov_far_mm[0]) * c.range_mm : c.res_h_px * (c.res_v_px || 1));

/**
 * Sort all cameras against the answers.
 *  fits      not ruled out, best first: fewest open points (to check or to ask), then fewest cautions, then the smallest.
 *            Among equals the first PICKS come from different brands, so one maker doesn't fill the list
 *  removed   ruled out by at least one rule
 *  gaps      things asked for that no fitting camera has a value for. Shown once, not on every camera
 *  reasons   per rule: how many cameras it removed, and how many it alone removed
 */
export function shortlist(cameras, answers, S) {
  const a = activeAnswers(answers), need = derive(a, S);
  const all = cameras.map((cam) => {
    const checks = evaluate(cam, a, S, need), n = (l) => checks.filter((x) => x.level === l).length;
    return { cam, checks, pass: n("pass"), warn: n("warn"), fail: n("fail"), unknown: n("unknown") };
  });
  const open = (x) => x.warn + x.unknown;
  const sorted = all.filter((x) => !x.fail).sort((x, y) => open(x) - open(y) || x.warn - y.warn || sizeOf(x.cam) - sizeOf(y.cam) || x.cam.verify - y.cam.verify || x.cam.id.localeCompare(y.cam.id));
  const removed = all.filter((x) => x.fail);

  const lead = sorted[0], picks = [];
  for (const x of sorted) {
    if (picks.length === PICKS || open(x) !== open(lead) || x.warn !== lead.warn) break;
    if (sizeOf(x.cam) <= sizeOf(lead.cam) * 2 && !picks.some((p) => p.cam.brand === x.cam.brand)) picks.push(x);
  }
  const fits = [...picks, ...sorted.filter((x) => !picks.includes(x))];

  const seen = new Map();
  for (const { checks } of fits) for (const k of checks) {
    const s = seen.get(k.key) ?? { key: k.key, label: k.label, n: 0, unknown: 0 };
    s.n++; if (k.level === "unknown") s.unknown++;
    seen.set(k.key, s);
  }
  const gaps = fits.length > 1 ? [...seen.values()].filter((s) => s.n === fits.length && s.unknown === s.n).map(({ key, label }) => ({ key, label })) : [];
  const by = new Map();
  for (const x of removed) for (const k of x.checks) if (k.level === "fail") {
    const s = by.get(k.key) ?? { key: k.key, label: k.label, count: 0, alone: 0 };
    s.count++; if (x.fail === 1) s.alone++;
    by.set(k.key, s);
  }
  return { app: appOf(a), need, fits, removed, gaps, reasons: [...by.values()].sort((x, y) => y.count - x.count) };
}

/** What the project needs besides the camera. General practice, so worded as advice. */
export function kit(answers) {
  const a = activeAnswers(answers), app = appOf(a), has = (s) => a.surf?.includes(s), out = [];
  if (!app) return out;
  if (app === "3d") {
    if (has("shiny") || has("clear") || has("dark")) out.push(["Test scan", "Shiny, transparent and very dark surfaces are hard for many 3D sensors. Send real parts for a test."]);
    if (a.motion !== "still") out.push(["Encoder", "A laser profiler needs a signal from the conveyor, so every line is taken at the right place."]);
  } else {
    const light = [has("shiny") && "Try soft, even light such as a dome for shiny parts.", has("clear") && "Try a light behind transparent parts.", has("dark") && "Dark parts need more light.",
      a.motion && a.motion !== "still" && "Moving parts need strong or flashing light, so the exposure can be short."].filter(Boolean);
    out.push(["Lighting", light.join(" ") || "Good, steady light often matters more than a better camera. Block daylight where you can."]);
    if (a.proc !== "inside") out.push(["Lens", "Cameras without a built-in lens need one that covers the sensor and suits the distance."]);
  }
  if (a.proc !== "inside" && app !== "3d") out.push(["PC and software", a.proc === "pc" ? "The camera only takes the picture. The software on the PC judges it." : "Needed unless you choose a smart camera or code reader."]);
  if (a.link?.includes("grab")) out.push(["Frame grabber", "A PC card for CoaXPress or Camera Link."]);
  if (a.wet && a.wet !== "dry") out.push(["Protection", "The lens, light and connectors need the same protection as the camera."]);
  return out;
}
