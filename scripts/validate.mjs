// Loads data/*.csv, converts types using schema.json, and validates.
// Run directly:  node scripts/validate.mjs     (exit code 1 if there are errors)
// Used by build.mjs through the exported functions. No dependencies.
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const schema = JSON.parse(readFileSync(join(ROOT, "schema.json"), "utf8"));
export const COLUMNS = Object.keys(schema.properties);
const BRAND_COLUMNS = ["id", "name", "country", "website", "colour_hex"];

// ---------- CSV ----------
export function parseCSV(text) {
  text = text.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  const nonEmpty = rows.filter((r) => r.some((v) => v.trim() !== ""));
  if (!nonEmpty.length) return { header: [], records: [] };
  const header = nonEmpty[0].map((h) => h.trim());
  const records = nonEmpty.slice(1).map((r, n) => ({ line: n + 2, cells: Object.fromEntries(header.map((h, i) => [h, (r[i] ?? "").trim()])) }));
  return { header, records };
}

export function toCSV(rows, columns) {
  const esc = (v) => {
    if (v == null) return "";
    const s = Array.isArray(v) ? v.join("|") : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns.join(","), ...rows.map((r) => columns.map((c) => esc(r[c])).join(","))].join("\r\n") + "\r\n";
}

// ---------- type conversion (driven by schema.json) ----------
function coerceScalar(v, type) {
  if (type === "number" || type === "integer") { const n = Number(v); return v !== "" && !Number.isNaN(n) ? n : v; }
  if (type === "boolean") { const s = v.toLowerCase(); return ["true", "yes", "1"].includes(s) ? true : ["false", "no", "0"].includes(s) ? false : v; }
  return v;
}
export function coerce(cells) {
  const rec = {};
  for (const [k, raw] of Object.entries(cells)) {
    if (raw === "") continue;
    const p = schema.properties[k];
    if (!p) { rec[k] = raw; continue; } // unknown column -> additionalProperties error
    if (p.type === "array") rec[k] = raw.split("|").map((s) => s.trim()).filter(Boolean).map((s) => coerceScalar(s, p.items?.type));
    else rec[k] = coerceScalar(raw, p.type);
  }
  return rec;
}

// ---------- minimal JSON Schema validator (subset listed in schema.json) ----------
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z")) && new Date(s + "T00:00:00Z").toISOString().startsWith(s);
const isUri = (s) => { try { return ["http:", "https:"].includes(new URL(s).protocol); } catch { return false; } };
function typeOk(t, v) {
  if (t === "integer") return Number.isInteger(v);
  if (t === "number") return typeof v === "number" && Number.isFinite(v);
  if (t === "array") return Array.isArray(v);
  if (t === "object") return v && typeof v === "object" && !Array.isArray(v);
  return typeof v === t;
}
export function check(s, v, path, errs) {
  if (s.allOf) s.allOf.forEach((sub) => check(sub, v, path, errs));
  if (s.if) { const e = []; check(s.if, v, path, e); if (!e.length && s.then) check(s.then, v, path, errs); }
  if (s.const !== undefined && v !== s.const) errs.push(`${path}: must be "${s.const}"`);
  if (s.enum && !s.enum.includes(v)) errs.push(`${path}: "${v}" is not one of ${s.enum.join(", ")}`);
  if (s.type && !typeOk(s.type, v)) { errs.push(`${path}: expected ${s.type}, got "${v}"`); return; }
  if (typeOk("object", v) && (s.properties || s.required)) {
    for (const r of s.required || []) if (v[r] === undefined) errs.push(`${path ? path + "." : ""}${r}: required`);
    for (const [k, val] of Object.entries(v)) {
      if (s.properties?.[k]) check(s.properties[k], val, k, errs);
      else if (s.additionalProperties === false) errs.push(`${k}: unknown column`);
    }
  }
  if (Array.isArray(v)) {
    if (s.minItems != null && v.length < s.minItems) errs.push(`${path}: needs at least ${s.minItems} item(s)`);
    if (s.maxItems != null && v.length > s.maxItems) errs.push(`${path}: at most ${s.maxItems} item(s)`);
    if (s.items) v.forEach((x, i) => check(s.items, x, `${path}[${i}]`, errs));
  }
  if (typeof v === "string") {
    if (s.minLength != null && v.length < s.minLength) errs.push(`${path}: empty`);
    if (s.pattern && !new RegExp(s.pattern).test(v)) errs.push(`${path}: "${v}" does not match ${s.pattern}`);
    if (s.format === "date" && !isDate(v)) errs.push(`${path}: "${v}" is not a YYYY-MM-DD date`);
    if (s.format === "uri" && !isUri(v)) errs.push(`${path}: "${v}" is not an http(s) URL`);
  }
  if (typeof v === "number") {
    if (s.minimum != null && v < s.minimum) errs.push(`${path}: ${v} < ${s.minimum}`);
    if (s.exclusiveMinimum != null && v <= s.exclusiveMinimum) errs.push(`${path}: must be > ${s.exclusiveMinimum}`);
    if (s.maximum != null && v > s.maximum) errs.push(`${path}: ${v} > ${s.maximum}`);
  }
}

// ---------- load everything ----------
export function loadData(dataDir = join(ROOT, "data")) {
  const errors = [], warnings = [];
  const brandsFile = join(dataDir, "brands.csv");
  const b = parseCSV(readFileSync(brandsFile, "utf8"));
  for (const c of BRAND_COLUMNS) if (!b.header.includes(c)) errors.push(`brands.csv: missing column ${c}`);
  const brands = b.records.map(({ line, cells }) => {
    if (!/^[a-z0-9-]+$/.test(cells.id)) errors.push(`brands.csv:${line}: bad id "${cells.id}"`);
    if (!/^#[0-9a-fA-F]{6}$/.test(cells.colour_hex)) errors.push(`brands.csv:${line}: colour_hex must be #RRGGBB`);
    if (cells.website && !isUri(cells.website)) errors.push(`brands.csv:${line}: website is not a URL`);
    return { id: cells.id, name: cells.name, country: cells.country, website: cells.website, colour_hex: cells.colour_hex };
  });
  const brandIds = new Set(brands.map((x) => x.id));

  const cameras = [];
  const files = readdirSync(dataDir).filter((f) => f.endsWith(".csv") && f !== "brands.csv" && !f.startsWith("_"));
  for (const file of files) {
    const { header, records } = parseCSV(readFileSync(join(dataDir, file), "utf8"));
    for (const h of header) if (!COLUMNS.includes(h)) errors.push(`${file}: unknown column "${h}"`);
    for (const { line, cells } of records) {
      const rec = coerce(cells);
      const where = `${file}:${line}${rec.id ? ` (${rec.id})` : ""}`;
      const errs = [];
      check(schema, rec, "", errs);
      if (rec.brand && !brandIds.has(rec.brand)) errs.push(`brand "${rec.brand}" is not in brands.csv`);
      if (rec.brand && file !== rec.brand + ".csv") errs.push(`brand "${rec.brand}" is in the wrong file (expected ${rec.brand}.csv)`);
      if (rec.id && rec.brand && !rec.id.startsWith(rec.brand + "-")) errs.push(`id must start with "${rec.brand}-"`);
      errs.forEach((e) => errors.push(`${where}: ${e}`));
      warnings.push(...rangeWarnings(rec).map((w) => `${where}: ${w}`));
      cameras.push({ ...rec, _where: where });
    }
  }
  const seen = new Map();
  for (const c of cameras) {
    if (!c.id) continue;
    if (seen.has(c.id)) errors.push(`duplicate id "${c.id}" in ${seen.get(c.id)} and ${c._where}`);
    else seen.set(c.id, c._where);
  }
  return { brands, cameras: cameras.map(({ _where, ...c }) => c), errors, warnings };
}

// ---------- plausibility warnings (do not fail the build) ----------
export function rangeWarnings(c, now = new Date()) {
  const w = [];
  // SWIR sensors reach 25–30 µm pixels (e.g. Goldeye 008, Linea SWIR 512)
  if (c.pixel_um != null && (c.pixel_um < 1 || c.pixel_um > 30)) w.push(`pixel_um ${c.pixel_um} outside 1-30`);
  if (c.fov_near_mm && c.fov_far_mm && c.fov_far_mm[0] < c.fov_near_mm[0]) w.push(`fov_far_mm < fov_near_mm`);
  if (c.res_x_um?.length === 2 && c.res_x_um[1] < c.res_x_um[0]) w.push(`res_x_um far < near`);
  if (c.fps_max != null && (c.fps_max < 0.1 || c.fps_max > 10000)) w.push(`fps_max ${c.fps_max} looks implausible`);
  // TDI line scan reaches 1 MHz (Teledyne Linea HS2)
  if (c.line_rate_khz != null && c.line_rate_khz > 1000) w.push(`line_rate_khz ${c.line_rate_khz} looks implausible`);
  if (c.category === "area" && c.fps_max == null) w.push(`no fps_max`);
  if (c.checked && /^\d{4}-\d{2}-\d{2}$/.test(c.checked)) {
    const months = (now - new Date(c.checked + "T00:00:00Z")) / (30.44 * 864e5);
    if (months > 18) w.push(`checked ${c.checked} is older than 18 months`);
    if (months < -0.5) w.push(`checked ${c.checked} is in the future`);
  }
  return w;
}

// ---------- coverage report ----------
export function coverage(brands, cameras) {
  const cats = schema.properties.category.enum;
  const lines = [`${"brand".padEnd(14)}${cats.map((c) => c.padStart(12)).join("")}${"total".padStart(8)}${"verify".padStart(9)}  oldest checked`];
  for (const b of brands) {
    const mine = cameras.filter((c) => c.brand === b.id);
    if (!mine.length) { lines.push(`${b.id.padEnd(14)}  (no cameras yet)`); continue; }
    const v = mine.filter((c) => c.verify).length;
    const oldest = mine.map((c) => c.checked).filter(Boolean).sort()[0] || "-";
    lines.push(`${b.id.padEnd(14)}${cats.map((cat) => String(mine.filter((c) => c.category === cat).length || "").padStart(12)).join("")}${String(mine.length).padStart(8)}${(Math.round((100 * v) / mine.length) + "%").padStart(9)}  ${oldest}`);
  }
  const v = cameras.filter((c) => c.verify).length;
  lines.push(`${"TOTAL".padEnd(14)}${cats.map((cat) => String(cameras.filter((c) => c.category === cat).length).padStart(12)).join("")}${String(cameras.length).padStart(8)}${((cameras.length ? Math.round((100 * v) / cameras.length) : 0) + "%").padStart(9)}`);
  return lines.join("\n");
}

export function report({ errors, warnings }) {
  warnings.forEach((w) => console.warn("WARN  " + w));
  errors.forEach((e) => console.error("ERROR " + e));
  console.log(`\n${errors.length} error(s), ${warnings.length} warning(s)`);
}

// ---------- CLI ----------
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const data = loadData();
  console.log(coverage(data.brands, data.cameras) + "\n");
  report(data);
  process.exit(data.errors.length ? 1 : 0);
}
