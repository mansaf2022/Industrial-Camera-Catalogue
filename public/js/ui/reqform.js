// Requirement inputs shared by the wizard and the camera page.
// The requirement is kept in the URL query (shareable) and in sessionStorage (carried between pages).
import { esc } from "../util.js";
import { APPS } from "../calc.js";

/** Input fields. label may depend on the application. */
export const FIELDS = [
  { key: "fov_w", apps: ["2d", "code", "line", "3d"], unit: "mm", step: 1, label: { "2d": "FOV width", code: "FOV width", line: "Web width", "3d": "Part width" },
    help: { "3d": "Across the laser line (profilers) or the part width (snapshot)." } },
  { key: "fov_h", apps: ["2d", "code", "3d"], unit: "mm", step: 1, label: { "2d": "FOV height", code: "FOV height (along travel)", "3d": "Part length" },
    help: { "2d": "0 = use the camera's aspect ratio.", "3d": "Used by snapshot 3D cameras only." } },
  { key: "feature", apps: ["2d", "line", "3d"], unit: "mm", step: 0.01, label: "Smallest feature / defect" },
  { key: "ppf", apps: ["2d", "line", "3d"], unit: "px", step: 1, label: "Pixels across the feature", help: "3 is a common minimum; 4–5 for measurement." },
  { key: "code_type", apps: ["code"], type: "select", options: [["2d", "2D (Data Matrix, QR)"], ["1d", "1D barcode"]], label: "Code type" },
  { key: "module", apps: ["code"], unit: "mm", step: 0.01, label: "Module / narrow bar size" },
  { key: "code_len", apps: ["code"], unit: "mm", step: 1, label: "Code length along travel" },
  { key: "height", apps: ["3d"], unit: "mm", step: 1, label: "Height range to measure" },
  { key: "z_step", apps: ["3d"], unit: "µm", step: 1, label: "Smallest height step" },
  { key: "wd", apps: ["2d", "code", "line", "3d"], unit: "mm", step: 1, label: { "2d": "Working distance", code: "Working distance", line: "Working distance", "3d": "Sensor to part top" },
    help: { "3d": "0 = choose automatically (closest distance where the part fits).", "2d": "Used for the focal-length estimate.", line: "Used for the focal-length estimate." } },
  { key: "speed", apps: ["2d", "code", "line", "3d"], unit: "mm/s", step: 1, label: { "2d": "Part speed", code: "Part speed", line: "Web speed", "3d": "Conveyor / scan speed" }, help: { "2d": "0 = part is still." } },
  { key: "exposure_us", apps: ["2d", "code"], unit: "µs", step: 1, label: "Exposure time", help: "0 = just show the longest exposure that keeps blur ≤ 1 px." },
];
const SHORT = { fov_w: "w", fov_h: "h", feature: "f", ppf: "ppf", code_type: "ct", module: "m", code_len: "cl", height: "ht", z_step: "z", wd: "wd", speed: "v", exposure_us: "e" };
const STORE = "req";

const labelOf = (f, app) => (typeof f.label === "string" ? f.label : f.label[app]);
const helpOf = (f, app) => (typeof f.help === "string" ? f.help : f.help?.[app]);

/** A complete requirement for `app`, filling gaps from settings defaults. */
export function normalise(app, partial, S) {
  const a = APPS[app] ? app : "2d";
  const base = { app: a, ppf: S.px_per_feature, ...S.defaults[a] };
  const r = { ...base };
  for (const f of FIELDS) {
    if (!f.apps.includes(a)) continue;
    const v = partial?.[f.key];
    if (v === undefined || v === null || v === "") continue;
    if (f.type === "select") { if (f.options.some(([o]) => o === v)) r[f.key] = v; }
    else if (Number.isFinite(Number(v)) && Number(v) >= 0) r[f.key] = Number(v);
  }
  return r;
}

export function fromQuery(params) {
  const out = { app: params.get("app") || undefined };
  for (const [k, s] of Object.entries(SHORT)) if (params.has(s)) out[k] = params.get(s);
  return out;
}
export function toQuery(req) {
  const p = new URLSearchParams({ app: req.app });
  for (const f of FIELDS) if (f.apps.includes(req.app) && req[f.key] != null) p.set(SHORT[f.key], req[f.key]);
  return p.toString();
}
export function saveReq(req) { try { sessionStorage.setItem(STORE, JSON.stringify(req)); } catch {} }
export function loadReq() { try { return JSON.parse(sessionStorage.getItem(STORE) || "null"); } catch { return null; } }

/** Render the inputs for req.app into root. onChange(newReq) fires on every edit. */
export function renderForm(root, req, onChange, { compact = false } = {}) {
  const fields = FIELDS.filter((f) => f.apps.includes(req.app));
  root.innerHTML = `<div class="req-grid${compact ? " compact" : ""}">${fields.map((f) => {
    const id = `rq-${f.key}-${Math.random().toString(36).slice(2, 7)}`;
    const help = helpOf(f, req.app);
    const input = f.type === "select"
      ? `<select id="${id}" data-k="${f.key}">${f.options.map(([v, l]) => `<option value="${v}"${req[f.key] === v ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`
      : `<div class="unit-input"><input id="${id}" data-k="${f.key}" type="number" min="0" step="${f.step}" value="${req[f.key] ?? ""}" inputmode="decimal"><span>${f.unit}</span></div>`;
    return `<label class="field" for="${id}"><span>${esc(labelOf(f, req.app))}</span>${input}${help && !compact ? `<small>${esc(help)}</small>` : ""}</label>`;
  }).join("")}</div>`;
  root.querySelectorAll("[data-k]").forEach((el) => el.addEventListener(el.tagName === "SELECT" ? "change" : "input", () => {
    const k = el.dataset.k;
    if (el.tagName === "SELECT") req[k] = el.value;
    else if (el.value !== "" && Number(el.value) >= 0) req[k] = Number(el.value);
    else return; // ignore empty / negative while typing
    onChange(req);
  }));
}
