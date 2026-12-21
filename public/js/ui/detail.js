// Camera page: specs, the requirement inputs, live pass/fail cards, a diagram and the formulas.
import { esc, num, megapixels, catLabel, inkOn, brandStyle } from "../util.js";
import { APPS, evaluate, formulasFor } from "../calc.js";
import { renderForm, normalise } from "./reqform.js";
import { diagramsFor } from "./diagram.js";
import { badge } from "./wizard.js";
import { pinButton } from "./compare.js";

const list = (a) => (a ? a.join(", ") : null);
const pair = (a, u) => (!a ? null : a.length === 2 ? `${num(a[0])} – ${num(a[1])} ${u} (near – far)` : `${num(a[0])} ${u}`);
const dims = (a) => a.map((x) => num(x, 1)).join(" × ");

export const appsFor = (cat) => Object.keys(APPS).filter((k) => APPS[k].cats.includes(cat));

/** [label, text] pairs. Also used by scripts/pages.mjs for the static camera pages. */
export function specRows(c) {
  const is3d = c.category.startsWith("3d");
  return [
    ["Category", catLabel(c.category)],
    ["Family", c.family],
    ["Status", c.status === "legacy" ? "Legacy (discontinued)" : "Current"],
    c.res_h_px && ["Resolution", c.res_v_px ? `${c.res_h_px} × ${c.res_v_px} px (${num(megapixels(c), 1)} MP)` : `${c.res_h_px} px line`],
    c.pixel_um && ["Pixel size", `${num(c.pixel_um)} µm`],
    (c.sensor_format || c.sensor_model) && ["Sensor", [c.sensor_model, c.sensor_format].filter(Boolean).join(", ")],
    c.shutter && ["Shutter", c.shutter],
    c.fps_max && ["Max frame rate", `${num(c.fps_max, 1)} fps (full resolution)`],
    c.line_rate_khz && [is3d ? "Scan rate (full range)" : "Max line rate", `${num(c.line_rate_khz, 2)} kHz`],
    is3d && ["Working range", `${num(c.clearance_mm, 1)} – ${num(c.clearance_mm + c.range_mm, 1)} mm from the sensor (clearance ${num(c.clearance_mm, 1)}, range ${num(c.range_mm, 1)} mm)`],
    is3d && ["FOV near → far", `${dims(c.fov_near_mm)} → ${dims(c.fov_far_mm)} mm`],
    c.res_x_um && ["X resolution", pair(c.res_x_um, "µm")],
    c.res_z_um && ["Z resolution", pair(c.res_z_um, "µm")],
    c.z_repeat_um != null && ["Z repeatability", `${num(c.z_repeat_um)} µm`],
    c.interface && ["Interface", list(c.interface)],
    c.lens_mount && ["Lens", c.lens_mount],
    c.mono_color && ["Mono / colour", list(c.mono_color)],
    c.variants && ["Also covers", list(c.variants)],
    c.symbologies && ["Symbologies", list(c.symbologies)],
    c.min_module_mm && ["Min module", `${num(c.min_module_mm, 3)} mm`],
    c.dof_mm && ["Depth of field", `${num(c.dof_mm, 0)} mm`],
  ].filter(Boolean);
}

function derivedRows(c, req, d) {
  return [
    d.objPx != null && ["Object pixel", `${num(d.objPx, 4)} mm/px`],
    d.fov && d.fov.length === 2 && ["Covered FOV", `${num(d.fov[0], 1)} × ${num(d.fov[1], 1)} mm`],
    d.sensor && ["Sensor size", d.sensor.map((x) => num(x, 2)).join(" × ") + " mm"],
    d.focal && ["Focal length (approx.)", `${num(d.focal, 1)} mm → nearest ${d.lens} mm`],
    d.maxExp && ["Max exposure (≤ 1 px blur)", `${num(d.maxExp, 0)} µs`],
    d.linePeriodUs && ["Line period", `${num(d.linePeriodUs, 1)} µs`],
    d.top != null && ["Part position", `${num(d.top, 1)} – ${num(d.bottom, 1)} mm from sensor${d.auto ? " (auto)" : ""}`],
    d.spacing && ["Profile spacing", `${num(d.spacing * 1000, 1)} µm`],
  ].filter(Boolean);
}

export function renderCamera(root, { cam: c, brand: b, S, req, onReq, backHref }) {
  const apps = appsFor(c.category);
  const host = (() => { try { return new URL(c.source_url).hostname; } catch { return c.source_url; } })();
  root.innerHTML = `
    <a class="back" href="${backHref}">← Back</a>
    <header class="cam-head" style="${brandStyle(b)}">
      <div>
        <span class="brand-pill">${esc(b.name)}</span>
        <h2>${esc(c.model)} ${c.verify ? '<span class="verify" title="Contains an inferred or second-hand value">verify</span>' : ""}</h2>
        <p class="muted">${esc(c.family)} · ${esc(catLabel(c.category))}</p>
      </div>
      <div class="head-actions no-print">
        ${pinButton(c.id)}
        <button type="button" class="btn" data-print>Print summary</button>
        <a class="btn" href="${esc(c.source_url)}" target="_blank" rel="noopener noreferrer">Datasheet source ↗</a>
      </div>
    </header>
    <div class="cam-grid">
      <section class="card specs"><h3>Specifications</h3>
        <dl class="kv">${specRows(c).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
        ${c.notes ? `<p class="note"><strong>Notes:</strong> ${esc(c.notes)}</p>` : ""}
        <p class="note">Source: <a href="${esc(c.source_url)}" target="_blank" rel="noopener noreferrer">${esc(host)}</a> · checked ${esc(c.checked)}</p>
      </section>
      <section class="card req-card"><div class="card-bar"><h3>Your requirement</h3>
        ${apps.length > 1 ? `<div class="seg" role="radiogroup" aria-label="Application">${apps.map((a) => `<button type="button" role="radio" aria-checked="${a === req.app}" data-app="${a}">${esc(APPS[a].label)}</button>`).join("")}</div>` : ""}
        </div><div data-form></div></section>
      <section class="card result" aria-live="polite"><div class="card-bar"><h3>Result</h3><span data-badge></span></div>
        <div data-checks class="checks"></div>
        <div data-diagram class="diagrams" style="${brandStyle(b)}"></div>
        <dl class="kv" data-derived></dl>
        <details class="formulas"><summary>Formulas used</summary>
          <dl class="kv">${formulasFor(c.category).map(([k, v]) => `<dt>${esc(k)}</dt><dd><code>${esc(v)}</code></dd>`).join("")}</dl>
          <p class="note">Estimates for selection. Lens distortion, depth of field, lighting and surface finish are not modelled. Confirm with the vendor and with sample parts.</p>
        </details>
      </section>
    </div>`;

  const update = () => {
    const res = evaluate(c, req, S);
    root.querySelector("[data-badge]").innerHTML = badge(res.status);
    root.querySelector("[data-checks]").innerHTML = res.checks.length ? res.checks.map((x) => `
      <div class="check-card ${x.level}">
        <div class="check-label">${esc(x.label)}</div>
        <div class="check-value">${esc(x.value)}</div>
        ${x.need ? `<div class="check-need">need ${esc(x.need)}</div>` : ""}
        ${x.note ? `<div class="check-note">${esc(x.note)}</div>` : ""}
      </div>`).join("") : `<p class="muted">Enter a requirement to check this camera.</p>`;
    root.querySelector("[data-diagram]").innerHTML = diagramsFor(c, req, res, S).join("");
    root.querySelector("[data-derived]").innerHTML = derivedRows(c, req, res.derived).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("");
  };
  root.querySelector("[data-print]").addEventListener("click", () => print());
  root.querySelectorAll(".seg [data-app]").forEach((btn) => btn.addEventListener("click", () => {
    if (btn.dataset.app !== req.app) onReq(normalise(btn.dataset.app, {}, S), true);
  }));
  renderForm(root.querySelector("[data-form]"), req, (r) => { onReq(r, false); update(); }, { compact: false });
  update();
}
