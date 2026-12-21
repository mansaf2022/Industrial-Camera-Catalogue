// CSV (data/) -> validated JSON + CSV download in public/data/.
// Run:  node scripts/build.mjs
// Fails (exit 1, writes nothing) on schema errors, duplicate ids or missing source_url.
// Per-camera static pages and sitemap.xml are added in build step 5.
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, COLUMNS, loadData, coverage, report, toCSV } from "./validate.mjs";
import { writePages } from "./pages.mjs";

const data = loadData();
console.log(coverage(data.brands, data.cameras) + "\n");
report(data);
if (data.errors.length) {
  console.error("\nBuild FAILED: fix the errors above. Nothing was written.");
  process.exit(1);
}

const out = join(ROOT, "public", "data");
mkdirSync(out, { recursive: true });

const cameras = [...data.cameras].sort((a, b) => a.brand.localeCompare(b.brand) || a.family.localeCompare(b.family) || a.model.localeCompare(b.model, undefined, { numeric: true }));
const builtAt = new Date().toISOString();
const meta = {
  built: builtAt,
  count: cameras.length,
  brands: data.brands.length,
  byCategory: Object.fromEntries([...new Set(cameras.map((c) => c.category))].map((k) => [k, cameras.filter((c) => c.category === k).length])),
  verifyCount: cameras.filter((c) => c.verify).length,
  columns: COLUMNS,
};

const json = (v) => JSON.stringify(v, null, 1) + "\n";
writeFileSync(join(out, "cameras.json"), json(cameras));
writeFileSync(join(out, "brands.json"), json(data.brands));
writeFileSync(join(out, "meta.json"), json(meta));
writeFileSync(join(out, "cameras.csv"), "\uFEFF" + toCSV(cameras, COLUMNS));

// Calculation thresholds for the browser.
const settings = JSON.parse(readFileSync(join(ROOT, "settings.json"), "utf8"));
for (const k of ["px_per_feature", "ppm", "reads_per_pass_min", "blur_px_max", "lens_focal_lengths_mm", "defaults"]) {
  if (settings[k] == null) { console.error(`settings.json: missing "${k}"`); process.exit(1); }
}
writeFileSync(join(out, "settings.json"), json(settings));

// Static camera pages, list page, sitemap, robots, SEO tags.
const pages = writePages({ root: ROOT, cameras, brands: data.brands, meta, settings });
pages.warnings.forEach((w) => console.warn("WARN  " + w));
console.log(`Wrote ${pages.pages} static pages (camera/*.html, cameras.html)${settings.site?.url ? " + sitemap.xml" : ""}`);

console.log(`\nBuilt ${cameras.length} cameras from ${data.brands.length} brands -> public/data/ (${builtAt})`);
