// Results table: columns depend on the category; click a header to sort,
// click (or Enter on) a row to show notes, variants and the source.
import { esc, num, megapixels, catLabel, brandStyle } from "../util.js";
import { pinButton } from "./compare.js";

const list = (a) => (a ? a.join(", ") : "");
const pair = (a, d = 1) => (!a ? "" : a.length === 2 ? `${num(a[0], d)} – ${num(a[1], d)}` : num(a[0], d));
const dims = (a) => (a ? a.map((x) => num(x, 0)).join(" × ") : "");
const sub = (s) => (s ? `<div class="sub">${esc(s)}</div>` : "");
const wrange = (c) => (c.clearance_mm != null && c.range_mm != null ? `${num(c.clearance_mm, 1)} – ${num(c.clearance_mm + c.range_mm, 1)}` : "");
const has2D = (c) => (c.symbologies || []).some((s) => /matrix|qr|aztec|maxicode|pdf/i.test(s));
const has1D = (c) => (c.symbologies || []).some((s) => /code|ean|upc|codabar|2 of 5|interleaved/i.test(s));

/** One-line summary of the most important specs. Also used by scripts/pages.mjs. */
export function keySpec(c) {
  switch (c.category) {
    case "line": return `${c.res_h_px} px · ${num(c.pixel_um)} µm · ${num(c.line_rate_khz, 1)} kHz`;
    case "3d-profiler": return `${wrange(c)} mm range · FOV ${pair([c.fov_near_mm[0], c.fov_far_mm[0]])} mm`;
    case "3d-area": return `${wrange(c)} mm range · FOV ${dims(c.fov_near_mm)} → ${dims(c.fov_far_mm)} mm`;
    default: return `${num(megapixels(c), 1)} MP${c.pixel_um ? ` · ${num(c.pixel_um)} µm` : ""}${c.fps_max ? ` · ${num(c.fps_max, 0)} fps` : ""}`;
  }
}

/** Column definitions. sort() returns a number or string; null sorts last. */
const COLS = {
  brand: { label: "Brand", sort: (c, b) => b.name, html: (c, b) => `<span class="brand-tag"><i></i>${esc(b.name)}</span>` },
  model: {
    label: "Model", sort: (c) => c.model,
    html: (c) => `<strong>${esc(c.model)}</strong>${c.verify ? ' <span class="verify" title="Contains an inferred or second-hand value. See notes.">verify</span>' : ""}${c.status === "legacy" ? ' <span class="legacy">legacy</span>' : ""}${sub(c.family)}`,
  },
  category: { label: "Category", sort: (c) => catLabel(c.category), html: (c) => esc(catLabel(c.category)) },
  key: { label: "Key specs", sort: null, html: (c) => esc(keySpec(c)) },
  res: { label: "Resolution", num: true, sort: megapixels, html: (c) => (c.res_h_px ? `${c.res_h_px} × ${c.res_v_px}${sub(num(megapixels(c), 1) + " MP")}` : "") },
  pixels: { label: "Pixels", num: true, sort: (c) => c.res_h_px, html: (c) => num(c.res_h_px, 0) },
  pixel: { label: "Pixel µm", num: true, sort: (c) => c.pixel_um, html: (c) => num(c.pixel_um) },
  format: { label: "Sensor", sort: (c) => c.sensor_format, html: (c) => `${esc(c.sensor_format || "")}${sub(c.sensor_model)}` },
  shutter: { label: "Shutter", sort: (c) => c.shutter, html: (c) => esc(c.shutter || "") },
  fps: { label: "fps", num: true, sort: (c) => c.fps_max, html: (c) => num(c.fps_max, 1) },
  linerate: { label: "Line rate kHz", num: true, sort: (c) => c.line_rate_khz, html: (c) => num(c.line_rate_khz, 1) },
  scan: { label: "Scan rate kHz", num: true, sort: (c) => c.line_rate_khz, html: (c) => num(c.line_rate_khz, 1), title: "Full measurement range; higher rates need a reduced range" },
  iface: { label: "Interface", sort: (c) => list(c.interface), html: (c) => esc(list(c.interface)) },
  color: { label: "Mono / colour", sort: (c) => list(c.mono_color), html: (c) => esc(list(c.mono_color)) },
  wrange: { label: "Working range mm", num: true, sort: (c) => c.clearance_mm, html: (c) => wrange(c), title: "Distance from the sensor where it can measure" },
  fov1: { label: "FOV near – far mm", num: true, sort: (c) => c.fov_far_mm?.[0], html: (c) => pair([c.fov_near_mm[0], c.fov_far_mm[0]]) },
  fov2: { label: "FOV near → far mm", num: true, sort: (c) => c.fov_far_mm?.[0], html: (c) => `${dims(c.fov_near_mm)}${sub("→ " + dims(c.fov_far_mm))}` },
  xres: { label: "X res µm", num: true, sort: (c) => c.res_x_um?.[0], html: (c) => pair(c.res_x_um) },
  zrep: { label: "Z repeat µm", num: true, sort: (c) => c.z_repeat_um ?? c.res_z_um?.[0], html: (c) => (c.z_repeat_um != null ? num(c.z_repeat_um) : pair(c.res_z_um)) },
  compare: { label: "Compare", sort: null, html: (c) => pinButton(c.id, true) },
  codes: { label: "Codes", sort: (c) => (has2D(c) ? 2 : 1), html: (c) => [has1D(c) && "1D", has2D(c) && "2D"].filter(Boolean).join(" + ") + sub(`${(c.symbologies || []).length} symbologies`) },
};

export const COLSETS = {
  all: ["brand", "model", "category", "key", "iface", "compare"],
  area: ["brand", "model", "res", "pixel", "format", "shutter", "fps", "iface", "color", "compare"],
  smart: ["brand", "model", "res", "pixel", "format", "shutter", "fps", "iface", "color", "compare"],
  "code-reader": ["brand", "model", "res", "pixel", "format", "fps", "codes", "iface", "compare"],
  line: ["brand", "model", "pixels", "pixel", "format", "linerate", "iface", "compare"],
  "3d-profiler": ["brand", "model", "wrange", "fov1", "xres", "zrep", "scan", "iface", "compare"],
  "3d-area": ["brand", "model", "wrange", "fov2", "res", "xres", "zrep", "iface", "compare"],
};

export function sortRows(rows, sort, cat, brandOf) {
  const col = COLS[sort?.key];
  if (!col?.sort || !COLSETS[cat].includes(sort.key)) return rows;
  const dir = sort.dir === "desc" ? -1 : 1;
  return [...rows].sort((a, b) => {
    const x = col.sort(a, brandOf(a)), y = col.sort(b, brandOf(b));
    if (x == null || x === "") return 1;
    if (y == null || y === "") return -1;
    return (typeof x === "number" ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * dir;
  });
}

function detail(c, b) {
  const items = [
    c.variants && ["Also covers", list(c.variants)],
    c.symbologies && ["Symbologies", list(c.symbologies)],
    c.lens_mount && ["Lens", c.lens_mount],
    c.notes && ["Notes", c.notes],
    ["Source", `<a href="${esc(c.source_url)}" target="_blank" rel="noopener noreferrer">${esc(new URL(c.source_url).hostname)}</a> · checked ${esc(c.checked)}`, true],
  ].filter(Boolean);
  return `<dl class="detail">${items.map(([k, v, raw]) => `<dt>${k}</dt><dd>${raw ? v : esc(v)}</dd>`).join("")}</dl>
    <a class="btn small-btn" href="#/camera/${encodeURIComponent(c.id)}">Open camera page and calculate →</a>`;
}

export function renderTable(table, { rows, cat, sort, brandOf, open, onSort, onToggle }) {
  const cols = COLSETS[cat];
  const head = cols.map((k) => {
    const c = COLS[k];
    const active = sort?.key === k;
    const aria = active ? ` aria-sort="${sort.dir === "desc" ? "descending" : "ascending"}"` : "";
    const label = `${esc(c.label)}${active ? (sort.dir === "desc" ? " ▼" : " ▲") : ""}`;
    return `<th scope="col"${aria} class="${c.num ? "n" : ""}"${c.title ? ` title="${esc(c.title)}"` : ""}>${c.sort ? `<button type="button" data-sort="${k}">${label}</button>` : label}</th>`;
  }).join("");
  const body = rows.map((c) => {
    const b = brandOf(c);
    const isOpen = open.has(c.id);
    const cells = cols.map((k) => `<td class="c-${k}${COLS[k].num ? " n" : ""}">${COLS[k].html(c, b)}</td>`).join("");
    return `<tr class="row${isOpen ? " open" : ""}" data-id="${esc(c.id)}" tabindex="0" aria-expanded="${isOpen}" style="${brandStyle(b)}">${cells}</tr>` +
      (isOpen ? `<tr class="detail-row" style="${brandStyle(b)}"><td colspan="${cols.length}">${detail(c, b)}</td></tr>` : "");
  }).join("");
  table.innerHTML = `<thead><tr>${head}</tr></thead><tbody>${body}</tbody>`;

  table.querySelectorAll("th button").forEach((btn) => btn.addEventListener("click", () => onSort(btn.dataset.sort)));
  table.querySelectorAll("tr.row").forEach((tr) => {
    tr.addEventListener("click", (e) => { if (!e.target.closest("a, button")) onToggle(tr.dataset.id); });
    tr.addEventListener("keydown", (e) => {
      if (e.target !== tr) return; // let buttons inside the row handle their own keys
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggle(tr.dataset.id); }
    });
  });
}
