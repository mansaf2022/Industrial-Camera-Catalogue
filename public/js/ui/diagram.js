// Live SVG diagrams. Colours come from CSS variables so they follow the theme;
// --b is the brand colour of the camera being shown.
import { esc, num } from "../util.js";

const W = 420, H = 280;
let uid = 0;
// Each SVG gets its own marker id (several diagrams can be on one page).
const svg = (body, label) => {
  const id = `arr${++uid}`;
  return `<svg class="diagram" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}" xmlns="http://www.w3.org/2000/svg">
  <defs><marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
  ${body.replaceAll("url(#arr)", `url(#${id})`)}</svg>`;
};
const text = (x, y, s, cls = "", anchor = "middle") => `<text x="${x}" y="${y}" text-anchor="${anchor}" class="${cls}">${esc(s)}</text>`;
const dim = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="dim" marker-start="url(#arr)" marker-end="url(#arr)"/>`;
const camera = (cx, y) => `<rect x="${cx - 26}" y="${y}" width="52" height="34" rx="6" class="cam"/><rect x="${cx - 13}" y="${y + 34}" width="26" height="12" rx="2" class="lens"/>`;
const stateClass = (ok) => (ok === false ? "bad" : ok === true ? "good" : "");
const lvl = (res, key) => { const l = res.checks.find((c) => c.key === key)?.level; return l === "fail" ? false : l === "pass" ? true : null; };

/** 2D area camera: viewing cone from the camera to the FOV. */
export function cone(c, req, res) {
  const d = res.derived;
  if (!d.fov) return "";
  const cx = W / 2, top = 18, lensY = top + 46, fovY = 222, fovW = 320;
  const reqW = Math.min(fovW, (fovW * req.fov_w) / d.fov[0]);
  const x0 = cx - fovW / 2, x1 = cx + fovW / 2;
  return svg(`
    <polygon points="${cx - 10},${lensY} ${cx + 10},${lensY} ${x1},${fovY} ${x0},${fovY}" class="beam"/>
    ${camera(cx, top)}
    <line x1="${x0}" y1="${fovY}" x2="${x1}" y2="${fovY}" class="fov"/>
    <line x1="${cx - reqW / 2}" y1="${fovY + 7}" x2="${cx + reqW / 2}" y2="${fovY + 7}" class="req ${stateClass(lvl(res, "res") ?? lvl(res, "ppm"))}"/>
    ${dim(x0, fovY + 22, x1, fovY + 22)}
    ${text(cx, fovY + 40, `Covered FOV ${num(d.fov[0], 0)} × ${num(d.fov[1], 0)} mm · ${num(d.objPx, 3)} mm/px`)}
    ${text(cx, fovY - 8, `Your FOV ${num(req.fov_w, 0)} mm`, "small")}
    ${req.wd > 0 ? `${dim(28, lensY, 28, fovY)}${text(36, (lensY + fovY) / 2, `WD ${num(req.wd, 0)} mm`, "", "start")}` : ""}
    ${d.focal ? text(cx + 36, lensY - 4, `f ≈ ${num(d.focal, 1)} mm → ${d.lens} mm lens`, "small", "start") : ""}
  `, "Camera viewing cone with working distance and field of view");
}

/** Line scan: top view of a moving web with the scan line. */
export function lineScan(c, req, res) {
  const d = res.derived;
  if (!d.objPx) return "";
  const y0 = 94, y1 = 212, xL = 30, xR = 380, lx = 205;
  const stripes = Array.from({ length: 9 }, (_, i) => `<line x1="${xL + 20 + i * 42}" y1="${y0}" x2="${xL + 20 + i * 42}" y2="${y1}" class="web-mark"/>`).join("");
  return svg(`
    <rect x="${xL}" y="${y0}" width="${xR - xL}" height="${y1 - y0}" class="web"/>
    ${stripes}
    <line x1="${lx}" y1="${y0 - 10}" x2="${lx}" y2="${y1 + 10}" class="scanline ${stateClass(lvl(res, "rate"))}"/>
    ${text(lx, y0 - 16, `scan line: ${c.res_h_px} px`, "small")}
    <line x1="${xL + 10}" y1="${y1 + 30}" x2="${xL + 110}" y2="${y1 + 30}" class="dim" marker-end="url(#arr)"/>
    ${text(xL + 120, y1 + 34, `${num(req.speed, 0)} mm/s`, "small", "start")}
    ${dim(xR + 14, y0, xR + 14, y1)}
    <text x="${xR + 26}" y="${(y0 + y1) / 2}" class="small" text-anchor="middle" transform="rotate(-90 ${xR + 26} ${(y0 + y1) / 2})">${esc(`${num(req.fov_w, 0)} mm`)}</text>
    ${text(W / 2, 24, `${num(d.objPx, 3)} mm per pixel and per line`)}
    ${text(W / 2, 44, d.lineRate ? `Needs ${num(d.lineRate, 1)} kHz (max ${num(c.line_rate_khz, 1)} kHz)` : "Enter a speed to get the line rate", "small")}
    ${text(W - 30, y1 + 34, d.focal ? `f ≈ ${num(d.focal, 1)} mm` : "", "small", "end")}
  `, "Top view of a moving web with the line-scan line across it");
}

/** 3D: side view of the working volume (trapezoid) with the part inside it. */
export function volume3d(c, req, res) {
  const d = res.derived;
  const yS = 16, yA = 62, yB = 238;                       // sensor, range top, range bottom (px)
  const near = c.fov_near_mm[0], far = c.fov_far_mm[0];
  const total = c.range_mm;
  // Drawing area x 100–330; CD/MR labels on the left, part distances on the right.
  const maxW = Math.max(far, near, req.fov_w || 0) * 1.04;
  const sx = 230 / maxW, cx = 215;
  const yOf = (mm) => yA + ((mm - c.clearance_mm) / total) * (yB - yA);
  const top = Math.max(yA - 30, Math.min(yB + 20, yOf(d.top))), bot = Math.max(yA - 30, Math.min(yB + 24, yOf(d.bottom)));
  const pw = Math.max(4, (req.fov_w || 0) * sx);
  const ok = res.checks.filter((x) => ["range", "fov"].includes(x.key)).every((x) => x.level === "pass");
  return svg(`
    <rect x="${cx - 30}" y="${yS}" width="60" height="22" rx="5" class="cam"/>
    <line x1="${cx}" y1="${yS + 22}" x2="${cx}" y2="${yA}" class="beam-line"/>
    <polygon points="${cx - (near * sx) / 2},${yA} ${cx + (near * sx) / 2},${yA} ${cx + (far * sx) / 2},${yB} ${cx - (far * sx) / 2},${yB}" class="beam vol"/>
    <rect x="${cx - pw / 2}" y="${top}" width="${pw}" height="${Math.max(3, bot - top)}" class="part ${ok ? "good" : "bad"}"/>
    ${text(cx - 10, yA - 6, `near ${num(near, 1)} mm`, "small", "end")}
    ${text(cx, yB + 16, `far ${num(far, 1)} mm`, "small")}
    ${dim(22, yS + 22, 22, yA)}${text(30, (yS + 22 + yA) / 2 + 4, `CD ${num(c.clearance_mm, 1)}`, "small", "start")}
    ${dim(22, yA, 22, yB)}${text(30, (yA + yB) / 2, `MR ${num(c.range_mm, 1)}`, "small", "start")}
    ${text(338, top + 4, `top ${num(d.top, 1)} mm`, "small", "start")}
    ${text(338, bot + 4 + (bot - top < 16 ? 12 : 0), `bottom ${num(d.bottom, 1)}`, "small", "start")}
    ${text(W / 2, H - 4, "distances from the sensor face", "small")}
  `, "Side view of the 3D working volume with the part inside");
}

/** Code reading: a few code modules with the pixel grid on top. */
export function moduleGrid(req, res, S) {
  const d = res.derived;
  if (d.ppm == null) return "";
  const pattern = ["11101", "10011", "01101", "11010", "10111"];
  const x0 = 40, y0 = 40, m = 40;                          // 5 × 5 modules, 40 px each
  const step = m / d.ppm;
  const lines = [];
  if (step >= 2.5) for (let p = 0; p <= 200 + 1e-6; p += step) {
    lines.push(`<line x1="${x0 + p}" y1="${y0}" x2="${x0 + p}" y2="${y0 + 200}" class="pxgrid"/>`, `<line x1="${x0}" y1="${y0 + p}" x2="${x0 + 200}" y2="${y0 + p}" class="pxgrid"/>`);
  }
  const t = S.ppm[req.code_type === "1d" ? "1d" : "2d"];
  const ok = d.ppm >= t.min;
  return svg(`
    ${pattern.map((row, r) => [...row].map((v, col) => (v === "1" ? `<rect x="${x0 + col * m}" y="${y0 + r * m}" width="${m}" height="${m}" class="module"/>` : "")).join("")).join("")}
    <rect x="${x0}" y="${y0}" width="200" height="200" class="module-frame"/>
    ${lines.join("")}
    ${text(270, 100, `${num(d.ppm, 1)} px`, `big ${ok ? "good" : "bad"}`, "start")}
    ${text(270, 122, req.code_type === "1d" ? "per narrow bar" : "per module", "small", "start")}
    ${text(270, 150, `need ≥ ${t.min}, good ≥ ${t.good}`, "small", "start")}
    ${text(270, 178, `module ${num(req.module, 3)} mm`, "small", "start")}
    ${text(270, 196, `pixel ${num(d.objPx, 4)} mm`, "small", "start")}
    ${step < 2.5 ? text(140, 262, "Pixel grid too fine to draw", "small") : ""}
  `, "Code modules with the camera pixel grid overlaid");
}

/** Pick the diagrams for a camera and application. */
export function diagramsFor(c, req, res, S) {
  if (c.category === "line") return [lineScan(c, req, res)];
  if (c.category.startsWith("3d")) return [volume3d(c, req, res)];
  return req.app === "code" ? [moduleGrid(req, res, S), cone(c, req, res)] : [cone(c, req, res)];
}
