// Static, crawlable pages generated from the data (build step 5):
//   public/camera/<id>.html   one page per camera (title, description, canonical, Open Graph, JSON-LD)
//   public/cameras.html       list of every camera, grouped by category and brand
//   public/sitemap.xml, public/robots.txt
// and refreshes the <!-- seo:start --> … <!-- seo:end --> block in index.html and about.html.
// Reuses the browser modules (spec rows, key specs) so the static and live pages always agree.
import { mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { esc, catLabel, CATEGORIES, inkOn, brandStyle } from "../public/js/util.js";
import { specRows } from "../public/js/ui/detail.js";
import { keySpec } from "../public/js/ui/table.js";

const SITE = "Industrial Camera Catalogue";

/** The header logo, inlined so its colours follow the site's own light/dark toggle (CSS: .site-logo).
 *  Source: public/img/logo.svg. Its <style> (OS dark-mode query) and provenance metadata are dropped here only. */
let logoCache;
export function logoMarkup() {
  if (logoCache) return logoCache;
  const src = readFileSync(new URL("../public/img/logo.svg", import.meta.url), "utf8");
  logoCache = src
    .replace(/<metadata>[\s\S]*?<\/metadata>/, "")
    .replace(/<style>[\s\S]*?<\/style>/, "")
    .replace(/\s+xmlns:c2pa="[^"]*"/, "")
    .replace(/\s+width="\d+"\s+height="\d+"/, "")
    .replace("<svg ", '<svg class="site-logo" focusable="false" ');
  return logoCache;
}
const THEME_BOOT = `<script>(function(){var t=null;try{t=localStorage.getItem("theme")}catch(e){}document.documentElement.dataset.theme=t||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light")})();</script>`;
const clip = (s, n) => (s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…");
const fmtDate = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** Head tags shared by every page. url/image are omitted when site.url is not set. */
function seoTags({ title, desc, url, image }) {
  return [
    url && `<link rel="canonical" href="${esc(url)}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${SITE}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(desc)}">`,
    url && `<meta property="og:url" content="${esc(url)}">`,
    image && `<meta property="og:image" content="${esc(image)}">`,
    image && `<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">`,
    `<meta name="twitter:card" content="${image ? "summary_large_image" : "summary"}">`,
  ].filter(Boolean).join("\n");
}

function shell({ title, desc, head = "", body, depth, url, image }) {
  const up = depth ? "../" : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="color-scheme" content="light dark">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; upgrade-insecure-requests">
${seoTags({ title, desc, url, image })}
${head}
${THEME_BOOT}
<link rel="icon" href="${up}favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${up}css/app.css">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top">
  <a class="brandmark" href="${up}index.html#/finder">
    <div class="site-title">${logoMarkup()}</div>
    <p class="tagline">Compare machine vision cameras across brands. Every spec links to its source.</p>
  </a>
  <nav class="nav" aria-label="Main">
    <a href="${up}index.html#/find">Find a camera</a>
    <a href="${up}index.html#/finder">Catalogue</a>
    <a href="${up}index.html#/wizard">Calculator</a>
    <a href="${up}index.html#/compare">Compare</a>
    <a href="${up}about.html" data-view="about">About</a>
  </nav>
  <button type="button" id="theme" class="icon-btn" aria-label="Switch theme">☾</button>
</header>
${body}
<script type="module">import { initTheme } from "${up || "./"}js/ui/theme.js"; initTheme(document.getElementById("theme"));</script>
</body>
</html>
`;
}

function footer(meta, up) {
  return `<footer class="foot">
  <span>Data last updated: <strong>${fmtDate(meta.built)}</strong> · ${meta.count} cameras · ${meta.brands} brands</span>
  <a href="${up}cameras.html">All cameras</a>
  <a href="${up}about.html">About, method &amp; reporting errors</a>
  <span class="muted">Independent reference, not affiliated with any manufacturer. Specs may contain errors. Always confirm with the datasheet.</span>
  <span class="muted">© 2026 Industrial Camera Catalogue · <a href="https://creativecommons.org/licenses/by-nc/4.0/" rel="license noopener noreferrer" target="_blank">CC BY-NC 4.0</a></span>
</footer>`;
}

function cameraPage(c, b, ctx) {
  const { meta, base, image, cameras, brandMap } = ctx;
  const name = `${b.name} ${c.model}`;
  const title = `${name} specs – ${catLabel(c.category)} | ${SITE}`;
  const desc = clip(`${name} (${c.family}, ${catLabel(c.category).toLowerCase()}): ${keySpec(c)}. Full specs with source link, plus a calculator for your FOV, feature size and speed.`, 158);
  const url = base && `${base}/camera/${c.id}.html`;
  const rows = specRows(c);
  const ld = {
    "@context": "https://schema.org", "@type": "Product", name, model: c.model,
    brand: { "@type": "Brand", name: b.name }, category: catLabel(c.category), description: desc,
    additionalProperty: rows.map(([k, v]) => ({ "@type": "PropertyValue", name: k, value: v })),
    ...(url ? { url } : {}),
  };
  // Internal links: same family, then same category.
  const related = [
    ...cameras.filter((x) => x.id !== c.id && x.family === c.family && x.brand === c.brand),
    ...cameras.filter((x) => x.id !== c.id && x.category === c.category && x.family !== c.family),
  ].slice(0, 8);
  let host = c.source_url; try { host = new URL(c.source_url).hostname; } catch {}
  const body = `
<main id="main" class="page static-cam" tabindex="-1">
  <nav class="crumbs" aria-label="Breadcrumb"><a href="../index.html#/finder">Catalogue</a> › <a href="../index.html#/finder?cat=${c.category}">${esc(catLabel(c.category))}</a> › <a href="../index.html#/finder?cat=${c.category}&amp;b=${b.id}">${esc(b.name)}</a></nav>
  <header class="cam-head" style="${brandStyle(b)}">
    <div>
      <span class="brand-pill">${esc(b.name)}</span>
      <h1>${esc(c.model)} ${c.verify ? '<span class="verify" title="Contains an inferred or second-hand value">verify</span>' : ""}</h1>
      <p class="muted">${esc(c.family)} · ${esc(catLabel(c.category))}</p>
    </div>
    <div class="head-actions">
      <a class="btn primary" href="../index.html#/camera/${encodeURIComponent(c.id)}">Calculate with this camera →</a>
      <a class="btn" href="${esc(c.source_url)}" target="_blank" rel="noopener noreferrer">Datasheet source ↗</a>
    </div>
  </header>
  <div class="cam-grid static">
    <section class="card specs"><h2 class="h3">Specifications</h2>
      <dl class="kv">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
      ${c.notes ? `<p class="note"><strong>Notes:</strong> ${esc(c.notes)}</p>` : ""}
      <p class="note">Source: <a href="${esc(c.source_url)}" target="_blank" rel="noopener noreferrer">${esc(host)}</a> · checked ${esc(c.checked)}${c.verify ? " · contains a value marked <em>verify</em>, see notes" : ""}</p>
    </section>
    <section class="card"><h2 class="h3">Will it do the job?</h2>
      <p>Open the <a href="../index.html#/camera/${encodeURIComponent(c.id)}">calculator for the ${esc(c.model)}</a> to check it against your field of view, smallest feature, working distance and speed, with a live diagram and the formulas used.</p>
      <p>Not sure it suits your job? <a href="../index.html#/find">Answer a few questions</a> to get a shortlist with reasons.</p>
      ${related.length ? `<h2 class="h3" style="margin-top:16px">Related cameras</h2><ul class="related">${related.map((r) => {
        const rb = brandMap.get(r.brand);
        return `<li style="${brandStyle(rb)}"><a href="${r.id}.html"><span class="brand-tag"><i></i>${esc(rb.name)}</span> <strong>${esc(r.model)}</strong></a><span class="muted small">${esc(keySpec(r))}</span></li>`;
      }).join("")}</ul>` : ""}
    </section>
  </div>
</main>
${footer(meta, "../")}`;
  const head = `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>`;
  return shell({ title, desc, head, body, depth: 1, url, image });
}

function listPage(ctx) {
  const { meta, base, image, cameras, brandMap } = ctx;
  const title = `All ${meta.count} industrial cameras by type and brand | ${SITE}`;
  const desc = clip(`Every camera in the ${SITE}: ${CATEGORIES.filter((c) => c.id !== "all" && meta.byCategory[c.id]).map((c) => `${meta.byCategory[c.id]} ${c.label.toLowerCase()}`).join(", ")}. Each links to full specs and a calculator.`, 158);
  const sections = CATEGORIES.filter((k) => k.id !== "all").map((k) => {
    const inCat = cameras.filter((c) => c.category === k.id);
    if (!inCat.length) return "";
    const byBrand = [...new Set(inCat.map((c) => c.brand))].map((id) => brandMap.get(id)).sort((a, b) => a.name.localeCompare(b.name));
    return `<section class="card"><h2 class="h3">${esc(k.label)} <span class="count">${inCat.length}</span></h2>
      ${byBrand.map((b) => `<h3 class="brand-h" style="${brandStyle(b)}"><i></i>${esc(b.name)}</h3><ul class="related">
        ${inCat.filter((c) => c.brand === b.id).map((c) => `<li style="${brandStyle(b)}"><a href="camera/${c.id}.html"><strong>${esc(c.model)}</strong></a> <span class="muted small">${esc(c.family)} · ${esc(keySpec(c))}</span></li>`).join("")}
      </ul>`).join("")}</section>`;
  }).join("");
  const body = `<main id="main" class="page about" tabindex="-1">
  <div class="page-head"><h1>All cameras</h1><p class="muted">${meta.count} cameras from ${meta.brands} brands. Use the <a href="index.html#/finder">catalogue</a> to filter and sort, or <a href="index.html#/find">answer a few questions</a> to get a shortlist for your job.</p></div>
  ${sections}
</main>
${footer(meta, "")}`;
  return shell({ title, desc, body, depth: 0, url: base && `${base}/cameras.html`, image });
}

/** Replace the seo block in a hand-written page, using its own <title> and description. */
function refreshSeo(file, url, image) {
  if (!existsSync(file)) return;
  let html = readFileSync(file, "utf8");
  const title = html.match(/<title>([^<]*)<\/title>/)?.[1] ?? SITE;
  const desc = html.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? "";
  const unesc = (s) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'");
  const block = `<!-- seo:start (generated by scripts/build.mjs) -->\n${seoTags({ title: unesc(title), desc: unesc(desc), url, image })}\n<!-- seo:end -->`;
  html = /<!-- seo:start[\s\S]*?<!-- seo:end -->/.test(html)
    ? html.replace(/<!-- seo:start[\s\S]*?<!-- seo:end -->/, block)
    : html.replace(/(<meta name="description"[^>]*>)/, `$1\n${block}`);
  const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; upgrade-insecure-requests">`;
  if (!html.includes('http-equiv="Content-Security-Policy"')) html = html.replace(/(<meta name="color-scheme"[^>]*>)/, `$1\n${csp}`);
  html = html.replace(/<!-- logo:start -->[\s\S]*?<!-- logo:end -->/, `<!-- logo:start -->${logoMarkup()}<!-- logo:end -->`);
  writeFileSync(file, html);
}

export function writePages({ root, cameras, brands, meta, settings }) {
  const pub = join(root, "public");
  const base = (settings.site?.url || "").trim().replace(/\/+$/, "");
  const warnings = [];
  if (!base) warnings.push("settings.json site.url is empty: canonical URLs, og:url, og:image and sitemap.xml are left out. Set it before publishing.");
  else if (!/^https:\/\//.test(base)) warnings.push(`site.url "${base}" should start with https://`);
  const image = base && existsSync(join(pub, "og-image.png")) ? `${base}/og-image.png` : null;
  const brandMap = new Map(brands.map((b) => [b.id, b]));
  const ctx = { meta, base, image, cameras, brandMap };

  // Camera pages: start from an empty folder so deleted cameras don't leave stale pages.
  const camDir = join(pub, "camera");
  rmSync(camDir, { recursive: true, force: true });
  mkdirSync(camDir, { recursive: true });
  for (const c of cameras) writeFileSync(join(camDir, `${c.id}.html`), cameraPage(c, brandMap.get(c.brand), ctx));
  writeFileSync(join(pub, "cameras.html"), listPage(ctx));

  // 404: GitHub Pages serves it for any missing path at any depth, so pin links to the site root.
  const notFound = shell({
    title: `Page not found | ${SITE}`, desc: "This page does not exist.", depth: 0,
    head: `${base ? `<base href="${esc(base)}/">` : ""}<meta name="robots" content="noindex">`,
    body: `<main id="main" class="page about" tabindex="-1"><section class="card">
  <h1>Page not found</h1>
  <p>That address doesn't match a page. The camera may have been renamed or removed.</p>
  <p><a class="btn primary" href="index.html#/finder">Browse the catalogue</a> <a class="btn" href="cameras.html">All cameras</a></p>
</section></main>
${footer(meta, "")}`,
  });
  writeFileSync(join(pub, "404.html"), notFound);

  // Sitemap + robots.
  const day = meta.built.slice(0, 10);
  if (base) {
    const urls = [[`${base}/`, day], [`${base}/cameras.html`, day], [`${base}/about.html`, day],
      ...cameras.map((c) => [`${base}/camera/${c.id}.html`, c.checked])];
    writeFileSync(join(pub, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([u, d]) => `  <url><loc>${esc(u)}</loc><lastmod>${d}</lastmod></url>`).join("\n")}\n</urlset>\n`);
  } else rmSync(join(pub, "sitemap.xml"), { force: true });
  writeFileSync(join(pub, "robots.txt"), `User-agent: *\nAllow: /\n${base ? `Sitemap: ${base}/sitemap.xml\n` : ""}`);

  refreshSeo(join(pub, "index.html"), base && `${base}/`, image);
  refreshSeo(join(pub, "about.html"), base && `${base}/about.html`, image);
  return { pages: cameras.length + 1, warnings };
}
