// Compare: up to 4 pinned cameras (kept in localStorage), a tray at the bottom of the page,
// and a side-by-side view with differences and the best values highlighted.
import { esc, num, megapixels, catLabel, brandStyle } from "../util.js";
import { APPS, evaluate } from "../calc.js";
import { badge } from "./wizard.js";

export const MAX = 4;
const KEY = "compare";

// ---------- store ----------
export function getPinned() {
  try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v.slice(0, MAX) : []; } catch { return []; }
}
function setPinned(ids) {
  try { localStorage.setItem(KEY, JSON.stringify(ids.slice(0, MAX))); } catch {}
  dispatchEvent(new CustomEvent("compare-change"));
}
export const isPinned = (id) => getPinned().includes(id);
/** Returns false (and does nothing) if the tray is full. */
export function togglePin(id) {
  const ids = getPinned();
  if (ids.includes(id)) { setPinned(ids.filter((x) => x !== id)); return true; }
  if (ids.length >= MAX) return false;
  setPinned([...ids, id]);
  return true;
}
export const replacePinned = (ids) => setPinned(ids);
export const clearPinned = () => setPinned([]);

/** Pin button HTML. State is synced by syncPins() after every change. */
export const pinButton = (id, compact = false) =>
  `<button type="button" class="pin${compact ? " compact" : ""}" data-pin="${esc(id)}" aria-pressed="false">${compact ? "+" : "+ Compare"}</button>`;

export function syncPins(root = document) {
  const ids = getPinned();
  root.querySelectorAll("[data-pin]").forEach((b) => {
    const on = ids.includes(b.dataset.pin);
    b.setAttribute("aria-pressed", on);
    const compact = b.classList.contains("compact");
    b.textContent = on ? (compact ? "✓" : "✓ In compare") : (compact ? "+" : "+ Compare");
    b.title = on ? "Remove from compare" : ids.length >= MAX ? `Compare holds up to ${MAX} cameras` : "Add to compare";
    b.setAttribute("aria-label", `${on ? "Remove from" : "Add to"} compare`);
  });
}

// ---------- tray ----------
export function renderTray(el, { camMap, brandOf, hidden }) {
  const cams = getPinned().map((id) => camMap.get(id)).filter(Boolean);
  const show = cams.length > 0 && !hidden;
  el.hidden = !show;
  document.body.classList.toggle("has-tray", show);
  if (!show) { document.documentElement.style.setProperty("--tray-h", "0px"); return; }
  el.innerHTML = `
    <span class="tray-title">Compare <span class="count">${cams.length}/${MAX}</span></span>
    <ul class="tray-items">${cams.map((c) => {
      const b = brandOf(c);
      return `<li style="${brandStyle(b)}"><i></i><span>${esc(b.name)} ${esc(c.model)}</span>
        <button type="button" class="x" data-unpin="${esc(c.id)}" aria-label="Remove ${esc(c.model)} from compare">×</button></li>`;
    }).join("")}</ul>
    <div class="tray-actions">
      <button type="button" class="link" data-clear-compare>Clear</button>
      <a class="btn primary" href="#/compare?ids=${cams.map((c) => encodeURIComponent(c.id)).join(",")}"${cams.length < 2 ? ' aria-disabled="true"' : ""}>Compare →</a>
    </div>`;
  watchTrayHeight(el);
}

/** Keep --tray-h equal to the space the fixed tray takes, so page content and the
 *  Finder table's scroll area stop above it (it wraps to 2+ rows on narrow screens). */
let trayObserver;
function watchTrayHeight(el) {
  const set = () => {
    const r = el.getBoundingClientRect();
    const h = el.hidden ? 0 : Math.ceil(innerHeight - r.top + 8);
    document.documentElement.style.setProperty("--tray-h", `${Math.max(0, h)}px`);
  };
  set();
  if (!trayObserver && "ResizeObserver" in window) {
    trayObserver = new ResizeObserver(set);
    trayObserver.observe(el);
    addEventListener("resize", set);
  }
}

// ---------- compare view ----------
const dims = (a) => (a ? a.map((x) => num(x, 1)).join(" × ") : null);
const pair = (a) => (!a ? null : a.length === 2 ? `${num(a[0])} – ${num(a[1])}` : num(a[0]));
const list = (a) => (a && a.length ? a.join(", ") : null);

/** Spec rows. better: which numeric value is "best" (high/low), or none. */
const ROWS = [
  { label: "Category", get: (c) => catLabel(c.category) },
  { label: "Family", get: (c) => c.family },
  { label: "Status", get: (c) => (c.status === "legacy" ? "Legacy" : "Current") },
  { label: "Resolution", get: (c) => (c.res_h_px ? (c.res_v_px ? `${c.res_h_px} × ${c.res_v_px} (${num(megapixels(c), 1)} MP)` : `${c.res_h_px} px line`) : null), val: (c) => megapixels(c) ?? c.res_h_px, better: "high" },
  { label: "Pixel size", get: (c) => (c.pixel_um ? `${num(c.pixel_um)} µm` : null), val: (c) => c.pixel_um },
  { label: "Sensor", get: (c) => [c.sensor_model, c.sensor_format].filter(Boolean).join(", ") || null },
  { label: "Shutter", get: (c) => c.shutter },
  { label: "Max frame rate", get: (c) => (c.fps_max ? `${num(c.fps_max, 1)} fps` : null), val: (c) => c.fps_max, better: "high" },
  { label: "Line / scan rate", get: (c) => (c.line_rate_khz ? `${num(c.line_rate_khz, 2)} kHz` : null), val: (c) => c.line_rate_khz, better: "high" },
  { label: "Working range", get: (c) => (c.clearance_mm != null ? `${num(c.clearance_mm, 1)} – ${num(c.clearance_mm + c.range_mm, 1)} mm` : null), val: (c) => c.range_mm, better: "high", hint: "deeper range is best" },
  { label: "FOV near → far", get: (c) => (c.fov_near_mm ? `${dims(c.fov_near_mm)} → ${dims(c.fov_far_mm)} mm` : null) },
  { label: "X resolution", get: (c) => (c.res_x_um ? `${pair(c.res_x_um)} µm` : null), val: (c) => c.res_x_um?.[0], better: "low" },
  { label: "Z resolution", get: (c) => (c.res_z_um ? `${pair(c.res_z_um)} µm` : null), val: (c) => c.res_z_um?.[0], better: "low" },
  { label: "Z repeatability", get: (c) => (c.z_repeat_um != null ? `${num(c.z_repeat_um)} µm` : null), val: (c) => c.z_repeat_um, better: "low" },
  { label: "Interface", get: (c) => list(c.interface) },
  { label: "Lens", get: (c) => c.lens_mount },
  { label: "Mono / colour", get: (c) => list(c.mono_color) },
  { label: "Symbologies", get: (c) => (c.symbologies ? `${c.symbologies.length}: ${c.symbologies.join(", ")}` : null), val: (c) => c.symbologies?.length, better: "high" },
  { label: "Data", get: (c) => (c.verify ? "Contains a 'verify' value" : "From vendor documents"), raw: (c) => (c.verify ? '<span class="verify">verify</span> see notes' : "From vendor documents") },
  { label: "Notes", get: (c) => c.notes, cls: "notes" },
  { label: "Source", get: (c) => c.source_url, raw: (c) => { let h = c.source_url; try { h = new URL(c.source_url).hostname; } catch {} return `<a href="${esc(c.source_url)}" target="_blank" rel="noopener noreferrer">${esc(h)}</a><div class="sub">checked ${esc(c.checked)}</div>`; } },
];

export function renderCompare(root, { cams, brandOf, S, req, wizardHref, onRemove }) {
  if (cams.length === 0) {
    root.innerHTML = `<div class="page-head"><h2>Compare</h2></div>
      <p class="empty">Nothing to compare yet. Use <strong>+ Compare</strong> in the catalogue, a shortlist or a camera page to pin up to ${MAX} cameras.</p>`;
    return;
  }
  const reqApps = req ? APPS[req.app] : null;
  const evals = cams.map((c) => (req && reqApps.cats.includes(c.category) ? evaluate(c, req, S) : null));
  const checkKeys = [...new Map(evals.flatMap((e) => (e ? e.checks : [])).map((x) => [x.key, x.label])).entries()];

  const head = `<tr><th scope="col"><span class="sr-only">Spec</span></th>${cams.map((c) => {
    const b = brandOf(c);
    return `<th scope="col" style="${brandStyle(b)}" class="cmp-head">
      <span class="brand-tag"><i></i>${esc(b.name)}</span>
      <a href="#/camera/${encodeURIComponent(c.id)}"><strong>${esc(c.model)}</strong></a>
      <button type="button" class="link small no-print" data-remove="${esc(c.id)}">Remove</button></th>`;
  }).join("")}</tr>`;

  const specRows = ROWS.map((r) => {
    const vals = cams.map((c) => r.get(c));
    if (vals.every((v) => v == null || v === "")) return "";
    const differs = new Set(vals.map((v) => v ?? "")).size > 1;
    let best = null;
    if (r.better && r.val) {
      const nums = cams.map((c) => r.val(c)).filter((v) => v != null);
      if (nums.length >= 2 && new Set(nums).size > 1) best = r.better === "high" ? Math.max(...nums) : Math.min(...nums);
    }
    return `<tr class="${differs ? "diff" : "same"}${r.cls ? " " + r.cls : ""}"><th scope="row">${esc(r.label)}${r.better ? `<div class="sub">${r.hint || (r.better === "high" ? "higher is better" : "lower is better")}</div>` : ""}</th>${cams.map((c, i) => {
      const isBest = best != null && r.val(c) === best;
      const content = r.raw ? r.raw(c) : vals[i] == null || vals[i] === "" ? '<span class="muted">–</span>' : esc(vals[i]);
      return `<td class="${isBest ? "best" : ""}">${content}${isBest ? ' <span class="best-tag">best</span>' : ""}</td>`;
    }).join("")}</tr>`;
  }).join("");

  const reqRows = req ? `
    <tr class="group"><th colspan="${cams.length + 1}">Against your requirement: ${esc(reqApps.label)} <a class="no-print" href="${wizardHref}">edit in the calculator</a></th></tr>
    <tr><th scope="row">Result</th>${evals.map((e, i) => `<td>${e ? badge(e.status) : `<span class="muted">Not this type of camera (${esc(catLabel(cams[i].category))})</span>`}</td>`).join("")}</tr>
    ${checkKeys.map(([key, label]) => `<tr><th scope="row">${esc(label)}</th>${evals.map((e) => {
      const x = e?.checks.find((k) => k.key === key);
      return x ? `<td class="lvl-${x.level}"><b>${esc(x.value)}</b>${x.need ? `<div class="sub">need ${esc(x.need)}</div>` : ""}</td>` : `<td><span class="muted">–</span></td>`;
    }).join("")}</tr>`).join("")}` : "";

  root.innerHTML = `
    <div class="page-head"><h2>Compare ${cams.length} camera${cams.length === 1 ? "" : "s"}</h2>
      <p class="muted">Rows that differ are marked. "Best" only applies where higher or lower is clearly better.</p></div>
    <div class="card-bar no-print">
      <label class="check"><input type="checkbox" data-only-diff> Only show rows that differ</label>
      <button type="button" class="btn" data-print>Print / save as PDF</button>
    </div>
    <div class="table-wrap cmp-wrap"><table class="cmp" style="--n:${cams.length}"><thead>${head}</thead><tbody>${specRows}${reqRows}</tbody></table></div>`;

  root.querySelector("[data-only-diff]").addEventListener("change", (e) => root.querySelector("table.cmp").classList.toggle("only-diff", e.target.checked));
  root.querySelector("[data-print]").addEventListener("click", () => print());
  root.querySelectorAll("[data-remove]").forEach((b) => b.addEventListener("click", () => onRemove(b.dataset.remove)));
}
