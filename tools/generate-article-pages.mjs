// generate-article-pages.mjs
// Elinfection — standalone article pages generator.
// Reads index.html (the exported artifact) in this directory, extracts the 43
// articles from #articleStore, and writes:
//   - articles/<slug>.html  (one standalone page per article, same design)
//   - assets/site.css       (the site's own <style> CSS, shared by all pages)
//   - sitemap.xml           (home + all article pages)
//   - llms.txt              (article links rewritten to /articles/<slug>.html)
// NOTE: no binary assets — the GitHub snapshot push only accepts UTF-8, so the
// header brand mark is an inline SVG, not the logo JPEG.
//
// Idempotent: safe to re-run after every daily article. Exits non-zero if
// any article is missing a title or publication date, or if fewer than 43
// articles are found.
//
// Usage: node tools/generate-article-pages.mjs
// Run from anywhere; paths resolve relative to this script's directory.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://elinfection.vercel.app';
// dateModified/lastmod in Africa/Cairo, not UTC (Cairo is ahead of UTC,
// so a UTC date would regress by a day in the early Cairo morning).
const TODAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());

const html = readFileSync(join(ROOT, 'index.html'), 'utf8');

// ---------------------------------------------------------------------------
// 1. Shared stylesheet: the site's own <style> block -> assets/site.css
// ---------------------------------------------------------------------------
const styleMatch = html.match(/<style[^>]*>([\s\S]*?)<\/style>/);
if (!styleMatch) throw new Error('No <style> block found in index.html');
mkdirSync(join(ROOT, 'assets'), { recursive: true });
writeFileSync(join(ROOT, 'assets', 'site.css'), styleMatch[1], 'utf8');

// ---------------------------------------------------------------------------
// 2. Footer HTML (verbatim from index.html), with in-page anchors rooted at /
// ---------------------------------------------------------------------------
const footerMatch = html.match(/<footer[\s\S]*?<\/footer>/);
if (!footerMatch) throw new Error('No <footer> found in index.html');
let footerHtml = rootAnchors(footerMatch[0]);
// Footer author line: exactly one "صاحب الموقع" line, Arabic name linked to
// the author page. index.html's footer already has a plain-English owner
// line, so REPLACE it instead of inserting a second one.
const ownerLine = '<div style="margin-top:6px">صاحب الموقع: <a rel="author" href="/ziad-salem.html">زياد سالم (<span dir="ltr" style="font-family:\'Archivo\',sans-serif">Ziad Salem</span>)</a></div>';
if (footerHtml.includes('صاحب الموقع')) {
  footerHtml = footerHtml.replace(/<div[^>]*>صاحب الموقع:[\s\S]*?<\/div>/, ownerLine);
} else {
  footerHtml = footerHtml.replace(
    /(<div class="brandline">[\s\S]*?<\/div>)/,
    `$1\n        ${ownerLine}`,
  );
}
// "عن زياد سالم" in the footer goes to the author page, never /#about.
footerHtml = footerHtml.replace(
  /<a href="\/#about">عن زياد سالم<\/a>/g,
  '<a href="/ziad-salem.html">عن زياد سالم (Ziad Salem)</a>',
);

// Google Fonts links from <head>
const fontLinks = (html.match(/<link[^>]*(?:fonts\.googleapis\.com|fonts\.gstatic\.com)[^>]*>/g) || []).join('\n    ');

// ---------------------------------------------------------------------------
// 4. Extract articles from #articleStore
// ---------------------------------------------------------------------------
const storeStart = html.indexOf('id="articleStore"');
if (storeStart < 0) throw new Error('No #articleStore found in index.html');
const storeHtml = html.slice(storeStart);

const articleRe = /<article class="article-card[^"]*" id="article-([a-z0-9_-]+)">/g;
const articles = [];
let m;
while ((m = articleRe.exec(storeHtml)) !== null) {
  const slug = m[1];
  const bodyStart = m.index + m[0].length;
  const bodyEnd = storeHtml.indexOf('</article>', bodyStart);
  if (bodyEnd < 0) throw new Error(`Unclosed article: ${slug}`);
  const body = storeHtml.slice(bodyStart, bodyEnd);
  articles.push({ slug, body });
}
if (articles.length < 43) {
  throw new Error(`Expected at least 43 articles, found ${articles.length}`);
}

// ---------------------------------------------------------------------------
// 5. Build one standalone page per article
// ---------------------------------------------------------------------------
mkdirSync(join(ROOT, 'articles'), { recursive: true });

for (const a of articles) {
  const title = textOf(a.body.match(/<h3>([\s\S]*?)<\/h3>/)?.[1] ?? '');
  const kicker = textOf(a.body.match(/article-kicker">([\s\S]*?)<\/span>/)?.[1] ?? '');
  const category = textOf(a.body.match(/التصنيف:\s*<b>([\s\S]*?)<\/b>/)?.[1] ?? '');
  const pub = a.body.match(/تاريخ النشر:[\s\S]*?<time datetime="([^"]+)">/)?.[1] ?? '';
  const mod = a.body.match(/آخر تحديث:[\s\S]*?<time datetime="([^"]+)">/)?.[1] ?? pub;
  if (!title) throw new Error(`Article ${a.slug} has no title`);
  if (!pub) throw new Error(`Article ${a.slug} has no publication date`);

  const description = makeDescription(a.body);
  const bodyHtml = transformBody(a.body, a.slug, title);
  const url = `${SITE}/articles/${a.slug}.html`;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: title,
    description,
    inLanguage: 'ar',
    articleSection: kicker || category,
    author: {
      '@type': 'Person',
      name: 'Ziad Salem',
      alternateName: 'زياد سالم',
      jobTitle: 'Training Manager at the Health Sciences Foundation for Healthcare',
      url: `${SITE}/ziad-salem.html`,
    },
    publisher: { '@type': 'Organization', name: 'Elinfection', url: `${SITE}/` },
    datePublished: pub,
    dateModified: TODAY,
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
  };

  const page = `<!DOCTYPE html>
<html lang="ar" dir="rtl" data-theme="dark">
<head>
<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=G-T9W4B9CH7H"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
  gtag('config', 'G-T9W4B9CH7H');
</script>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${esc(title)} — Elinfection</title>
<meta name="description" content="${esc(description)}" />
<link rel="canonical" href="${url}" />
<meta property="og:type" content="article" />
<meta property="og:title" content="${esc(title)} — Elinfection" />
<meta property="og:description" content="${esc(description)}" />
<meta property="og:url" content="${url}" />
<meta property="og:site_name" content="Elinfection" />
<meta property="article:published_time" content="${pub}" />
<meta property="article:modified_time" content="${TODAY}" />
<meta property="article:author" content="زياد سالم (Ziad Salem)" />
<link rel="author" href="https://elinfection.vercel.app/ziad-salem.html" />
<meta property="article:section" content="${esc(kicker || category)}" />
${fontLinks}
<link rel="stylesheet" href="/assets/site.css" />
<style>
  .article-topbar{display:flex;align-items:center;gap:14px;flex-wrap:wrap;max-width:1060px;margin:0 auto;padding:18px 20px 4px}
  .article-topbar .brand-link{display:flex;align-items:center;gap:10px;text-decoration:none;color:var(--text);font-weight:800;font-size:1.25rem}
  .article-topbar .brand-link svg{width:44px;height:44px;border-radius:12px;border:1px solid var(--line)}
  .article-topbar .brand-link .ltr{font-family:'Archivo',sans-serif}
  .article-topbar nav{display:flex;gap:8px;flex-wrap:wrap;margin-inline-start:auto}
  .article-page{max-width:860px;margin:0 auto;padding:18px 20px 40px}
  .article-crumb{margin:6px 0 16px}
  .article-crumb a{color:var(--teal);text-decoration:none;font-weight:700}
</style>
<script type="application/ld+json">
${JSON.stringify(jsonLd, null, 2)}
</script>
</head>
<body>
<header class="article-topbar">
  <a class="brand-link" href="/"><svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true"><rect width="44" height="44" rx="12" fill="#0d9488"/><path d="M22 10v24M10 22h24" stroke="#ffffff" stroke-width="6" stroke-linecap="round"/></svg><span>Elinfection</span></a>
  <nav>
    <a class="btn btn-ghost" href="/#articles">كل المقالات</a>
    <a class="btn btn-ghost" href="/ziad-salem.html">عن زياد سالم</a>
    <button type="button" class="tool-btn" id="themeToggle" aria-pressed="false"><span id="themeLabel">الوضع الفاتح</span></button>
    <button type="button" class="tool-btn" id="fontToggle" aria-pressed="false">خط أكبر للقراءة</button>
  </nav>
</header>
<main class="article-page">
  <div class="article-crumb"><a href="/#articles">← عودة لكل المقالات</a></div>
  <article class="article-card" id="article-${a.slug}">
${bodyHtml}
  </article>
</main>
${footerHtml}
<script>
  (function(){
    var themeBtn=document.getElementById('themeToggle');
    var themeLabel=document.getElementById('themeLabel');
    function sync(){var l=document.documentElement.getAttribute('data-theme')==='light';themeBtn.setAttribute('aria-pressed',l?'true':'false');themeLabel.textContent=l?'الوضع الليلي':'الوضع الفاتح';}
    themeBtn.addEventListener('click',function(){var h=document.documentElement;h.setAttribute('data-theme',h.getAttribute('data-theme')==='light'?'dark':'light');sync();});
    sync();
    var fontBtn=document.getElementById('fontToggle');
    fontBtn.addEventListener('click',function(){var h=document.documentElement;var big=h.getAttribute('data-font')==='large';if(big){h.removeAttribute('data-font');}else{h.setAttribute('data-font','large');}fontBtn.setAttribute('aria-pressed',big?'false':'true');});
  })();
</script>
</body>
</html>
`;
  writeFileSync(join(ROOT, 'articles', `${a.slug}.html`), page, 'utf8');
}

// ---------------------------------------------------------------------------
// 6. sitemap.xml: home + every article page
// ---------------------------------------------------------------------------
const sitemapEntries = [
  `  <url>\n    <loc>${SITE}/</loc>\n    <lastmod>${TODAY}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>1.0</priority>\n  </url>`,
  `  <url>\n    <loc>${SITE}/ziad-salem.html</loc>\n    <lastmod>${TODAY}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>0.9</priority>\n  </url>`,
  ...articles.map((a) => {
    const pub = a.body.match(/تاريخ النشر:[\s\S]*?<time datetime="([^"]+)">/)?.[1] ?? TODAY;
    return `  <url>\n    <loc>${SITE}/articles/${a.slug}.html</loc>\n    <lastmod>${pub}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>0.8</priority>\n  </url>`;
  }),
];
writeFileSync(
  join(ROOT, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapEntries.join('\n')}\n</urlset>\n`,
  'utf8',
);

// ---------------------------------------------------------------------------
// 7. llms.txt: rewrite article links from #article-<slug> to /articles/<slug>.html
//    and append any article not yet listed (new daily articles) under a
//    "latest" section, so no article is ever missing from llms.txt.
// ---------------------------------------------------------------------------
const llmsPath = join(ROOT, 'llms.txt');
if (existsSync(llmsPath)) {
  let llms = readFileSync(llmsPath, 'utf8');
  llms = llms.replace(
    new RegExp(`${SITE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/#article-([a-z0-9_-]+)`, 'g'),
    `${SITE}/articles/$1.html`,
  );
  const missing = articles.filter((a) => !llms.includes(`articles/${a.slug}.html`));
  if (missing.length > 0) {
    const lines = missing.map((a) => {
      const title = textOf(a.body.match(/<h3>([\s\S]*?)<\/h3>/)?.[1] ?? a.slug);
      return `- [${title}](${SITE}/articles/${a.slug}.html)`;
    });
    const section = `\n## Articles — latest\n\n${lines.join('\n')}\n`;
    if (llms.includes('## Articles — latest')) {
      llms = llms.replace('## Articles — latest\n', `## Articles — latest\n\n${lines.join('\n')}`);
    } else if (llms.includes('## Follow Elinfection')) {
      llms = llms.replace('## Follow Elinfection', `${section}\n## Follow Elinfection`);
    } else {
      llms = `${llms.trimEnd()}\n${section}`;
    }
  }
  if (!llms.includes('ziad-salem.html')) {
    llms = `${llms.trimEnd()}\n\n## Author\n\n- [About زياد سالم (Ziad Salem) — author page](${SITE}/ziad-salem.html)\n`;
  }
  writeFileSync(llmsPath, llms, 'utf8');
}

console.log(`OK: generated ${articles.length} article pages`);
for (const a of articles) console.log(` - articles/${a.slug}.html`);

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
function textOf(s) {
  return (s ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function makeDescription(body) {
  const p = body.match(/<div class="article-body">\s*<p>([\s\S]*?)<\/p>/)?.[1]
    ?? body.match(/<p>([\s\S]*?)<\/p>/)?.[1] ?? '';
  let t = textOf(p);
  if (t.length > 155) {
    t = t.slice(0, 152);
    const cut = t.lastIndexOf(' ');
    if (cut > 100) t = t.slice(0, cut);
    t += '…';
  }
  return t;
}

// Rewrite in-page article links to standalone URLs; root section anchors at /.
function rootAnchors(s) {
  return s
    // Author-page links must be absolute: article pages live under
    // /articles/, so ./ziad-salem.html would 404 as /articles/ziad-salem.html.
    .replace(/href="(?:\.\/|\.\.\/)?ziad-salem\.html"/g, 'href="/ziad-salem.html"')
    .replace(/href="\.\/#([a-z0-9-]+)"/g, 'href="/#$1"')
    .replace(/href="#([a-z][a-z0-9-]*)"/g, 'href="/#$1"');
}

function transformBody(body, slug, title) {
  let out = body;
  // Title h3 -> h1 (first h3 only, the article title)
  out = out.replace(/<h3>/, '<h1>').replace(/<\/h3>/, '</h1>');
  // Related-article links -> standalone pages
  out = out.replace(/href="#article-([a-z0-9_-]+)"/g, 'href="/articles/$1.html"');
  // Share-button URLs (URL-encoded and plain) -> canonical article URL
  const newUrl = `${SITE}/articles/${slug}.html`;
  out = out.split(`https%3A//elinfection.vercel.app/%23article-${slug}`).join(encodeURIComponent(newUrl));
  out = out.split(`https://elinfection.vercel.app/#article-${slug}`).join(newUrl);
  // Author / section anchors rooted at /
  out = rootAnchors(out);
  // SEO byline (2026-12-14): Arabic name + author-page link, never #about.
  out = out.replace(/href="\/#about"/g, 'href="/ziad-salem.html"');
  // Byline/meta author links: index.html bodies link only "Ziad Salem";
  // published article pages carry "زياد سالم (Ziad Salem)" — keep both.
  out = out.replace(
    /(<a rel="author" href="\/ziad-salem\.html">)<b class="ltr">Ziad Salem<\/b><\/a>/g,
    '$1زياد سالم (<b class="ltr">Ziad Salem</b>)</a>',
  );
  // Article signature: keep the Arabic name (index.html bodies sign only
  // "بقلم Ziad Salem"; the published article pages carry "بقلم زياد سالم
  // (Ziad Salem)" — regeneration must not drop it).
  out = out.replace(
    /بقلم (<span[^>]*>Ziad Salem<\/span>)/g,
    'بقلم زياد سالم ($1)',
  );
  out = out.replace(/بقلم Ziad Salem(?=[.،<])/g, 'بقلم زياد سالم (Ziad Salem)');
  if (!out.includes('زياد سالم')) {
    const byline = '<p class="article-edu-note">بقلم <a rel="author" href="/ziad-salem.html">زياد سالم (Ziad Salem)</a></p>';
    out = out.includes('<div class="share-bar">')
      ? out.replace('<div class="share-bar">', `${byline}\n          <div class="share-bar">`)
      : `${out}\n${byline}`;
  }
  return out;
}
