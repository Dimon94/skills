#!/usr/bin/env node
// check-responsive-strategy.mjs — find the layouts that were sized for three artboards instead of for
// the content: components that ask the viewport (px media queries in component styles) instead of
// their container, breakpoints that overlap or come from the user agent, 100vh screens whose bottom
// sits under a phone's toolbar and keyboard, things revealed or opened only on hover (so touch never
// sees them), fixed px widths that scroll sideways on a phone, font sizes in vw that don't zoom and
// clamps that can't reach 200%, inputs that make iOS zoom, viewport-fit=cover with no safe-area
// padding, viewport metas that block zoom, and @container queries with no container.
//
// Zero dependencies. Heuristic, not a parser: treat the output as a first pass that a human
// (or Claude) confirms in context.
//
//   node check-responsive-strategy.mjs [dirs…] [--only rule,rule] [--json] [--check] [--all]
//
// --only    run some rules: component-media, breakpoints, viewport-height, hover-only, fixed-width,
//           fluid-type, safe-area, viewport-meta, container
// --json    machine-readable output
// --check   exit 1 when there are ✗ findings (for CI / pre-commit)
// --all     list every ? finding instead of folding them per file

import fs from 'node:fs';
import path from 'node:path';

// ---------- args ----------
const argv = process.argv.slice(2);
const opt = { dirs: [], only: null, json: false, check: false, all: false };
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--only') opt.only = new Set(argv[++i].split(',').map(s => s.trim()));
  else if (a === '--json') opt.json = true;
  else if (a === '--check') opt.check = true;
  else if (a === '--all') opt.all = true;
  else opt.dirs.push(a);
}
if (!opt.dirs.length) opt.dirs.push('.');
const RULES = ['component-media', 'breakpoints', 'viewport-height', 'hover-only', 'fixed-width', 'fluid-type', 'safe-area', 'viewport-meta', 'container'];
const on = r => !opt.only || opt.only.has(r);

// ---------- file walk ----------
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'out', 'coverage', 'vendor', '.svelte-kit',
  '.nuxt', '.turbo', '.cache', '.output', '.vercel', '__snapshots__', '__tests__', '__mocks__', 'storybook-static', 'fixtures', 'public']);
const CODE = new Set(['.html', '.htm', '.jsx', '.tsx', '.js', '.ts', '.mjs', '.vue', '.svelte', '.astro']);
const STYLE = new Set(['.css', '.scss', '.less', '.pcss']);
const files = [], pkgs = [];
function walk(p, top) {
  let st; try { st = fs.statSync(p); } catch { return; }
  if (st.isDirectory()) {
    const b = path.basename(p);
    if (!top && (SKIP_DIRS.has(b) || b.startsWith('.'))) return;
    for (const f of fs.readdirSync(p)) walk(path.join(p, f));
    return;
  }
  const ext = path.extname(p).toLowerCase(), base = path.basename(p);
  if (base === 'package.json') { try { pkgs.push({ dir: path.dirname(path.resolve(p)), json: JSON.parse(fs.readFileSync(p, 'utf8')) }); } catch {} return; }
  if (!CODE.has(ext) && !STYLE.has(ext)) return;
  if (/\.min\.|\.d\.ts$|\.test\.|\.spec\.|\.stories\.|^responsive-strategy\.(js|css)$|^check-[\w-]+\.mjs$/.test(base)) return;
  const src = fs.readFileSync(p, 'utf8');
  if (src.length > 600_000 || src.split('\n', 5).some(l => l.length > 3000)) return;   // bundles, minified
  files.push({ file: p, ext, src, style: STYLE.has(ext) });
}
opt.dirs.forEach(d => walk(d, true));

// ---------- helpers ----------
function lines(f) { if (!f.nl) { f.nl = [0]; for (let i = 0; i < f.src.length; i++) if (f.src.charCodeAt(i) === 10) f.nl.push(i + 1); } return f.nl; }
function lineAt(f, i) { const nl = lines(f); let lo = 0, hi = nl.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; nl[m] <= i ? lo = m : hi = m - 1; } return lo + 1; }
const clip = s => { s = s.replace(/\s+/g, ' ').trim(); return s.length > 72 ? s.slice(0, 69) + '…' : s; };
/* an opening tag from "<" at i: its attributes (quotes and {…} skipped) and the index after ">" */
function tagAt(src, i) {
  let k = i + 1, depth = 0;
  for (; k < src.length; k++) {
    const c = src[k];
    if (c === '"' || c === "'") { if (depth) continue; const j = src.indexOf(c, k + 1); if (j < 0) break; k = j; continue; }
    if (c === '{') depth++; else if (c === '}') depth--;
    else if (c === '>' && depth <= 0) break;
  }
  const raw = src.slice(i, k + 1), name = raw.match(/^<([\w.:-]+)/)?.[1] ?? '';
  return { name, attrs: raw.slice(name.length + 1, -1), end: k + 1 };
}

/* CSS → flat rules { sels, body, at, media, cont } with nesting resolved, plus every at-rule prelude,
   for .css, .scss, .less, <style> blocks and styled-components / css`` templates */
function splitSel(s) { const out = []; let d = 0, cur = ''; for (const c of s) { if (c === '(' || c === '[') d++; if (c === ')' || c === ']') d--; if (c === ',' && !d) { out.push(cur.trim()); cur = ''; } else cur += c; } if (cur.trim()) out.push(cur.trim()); return out; }
function parseCss(text, offset, scss, ats) {
  let t = text.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '));
  if (scss) t = t.replace(/(^|[^:"'\\])\/\/[^\n]*/g, (m, p) => p + ' '.repeat(m.length - p.length));
  t = t.replace(/#\{[^}]*\}/g, m => 'x'.repeat(m.length));
  const out = [], stack = []; let buf = '', at = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '"' || c === "'") { const j = t.indexOf(c, i + 1); if (j < 0) break; if (!buf.trim()) at = i; buf += t.slice(i, j + 1); i = j; continue; }
    if (c === '{') {
      const pre = buf.trim();
      if (/^@(media|container)\b/.test(pre)) ats.push({ pre, at: offset + at, parent: stack.map(s => s.pre).join(' ') });
      stack.push({ pre, at: offset + at, body: '', rule: !pre.startsWith('@') && !stack.some(f => /^@(-\w+-)?keyframes|^@font-face/.test(f.pre)) }); buf = ''; continue;
    }
    if (c === ';') { if (stack.length) stack.at(-1).body += buf + ';'; buf = ''; continue; }
    if (c === '}') {
      const f = stack.pop(); if (!f) { buf = ''; continue; }
      f.body += buf; buf = '';
      if (f.rule && f.pre) {
        let sels = [''];
        for (const g of [...stack.filter(s => s.rule), f]) {
          const next = [];
          for (const p of sels) for (const s of splitSel(g.pre)) next.push(!p ? s.replace(/&/g, '') : s.includes('&') ? s.replace(/&/g, p) : `${p} ${s}`);
          sels = next.slice(0, 60);
        }
        out.push({ sels, sel: sels.join(', '), body: f.body, at: f.at,
          media: stack.filter(s => /^@media/.test(s.pre)).map(s => s.pre).join(' '), cont: stack.filter(s => /^@container/.test(s.pre)).map(s => s.pre).join(' ') });
      }
      continue;
    }
    if (!buf.trim() && /\S/.test(c)) at = i;
    buf += c;
  }
  return out;
}
/* ${…} in a template literal → zeros of the same length (braces balanced, so arrow functions don't end the rule) */
function blankExpr(t) {
  let out = '', i = 0;
  while (i < t.length) {
    if (t[i] === '$' && t[i + 1] === '{') { let d = 0, k = i + 1; for (; k < t.length; k++) { if (t[k] === '{') d++; else if (t[k] === '}' && --d === 0) break; } out += '0'.repeat(k + 1 - i); i = k + 1; continue; }
    out += t[i++];
  }
  return out;
}
/* is this style source a component's? CSS modules, styled-components, SFC <style> blocks, files under components/ */
const COMPONENT_DIR = /(^|[\\/])(components?|ui|widgets|blocks|elements|primitives)[\\/]/i;
const PAGE_DIR = /(^|[\\/])(pages?|app|routes|layouts?|views|screens|templates|styles|theme|global)[\\/]/i;
function cssOf(f) {
  if (f.css) return f.css;
  const out = [], ats = []; f.ats = ats;
  const scss = /\.(scss|less)$/.test(f.ext);
  const compFile = (/\.module\.(css|scss|less)$/.test(f.file) && (COMPONENT_DIR.test(f.file) || !PAGE_DIR.test(f.file)) || COMPONENT_DIR.test(f.file)) && !/global|reset|base|theme|tokens|variables/i.test(path.basename(f.file));
  const tag = (list, comp) => list.forEach(r => r.comp = comp);
  if (f.style) { const r = parseCss(f.src, 0, scss, ats); tag(r, compFile); ats.forEach(a => a.comp = compFile); return f.css = r; }
  for (const m of f.src.matchAll(/<style([^>]*)>([\s\S]*?)<\/style>/gi)) {
    const before = ats.length, sfc = /\.(vue|svelte|astro)$/.test(f.ext) && !/global/.test(m[1]);
    const r = parseCss(m[2], m.index + m[0].indexOf(m[2]), /lang=["'](scss|less)/.test(m[1]), ats);
    tag(r, sfc || compFile); ats.slice(before).forEach(a => a.comp = sfc || compFile); out.push(...r);
  }
  for (const m of f.src.matchAll(/\b(?:styled(?:\.\w+|\([^)]*\))(?:\.attrs\([^`]*?\)|\.withConfig\([^`]*?\))?(?:<[^`>]*(?:>[^`>]*)?>)?|css|createGlobalStyle|keyframes)\s*`/g)) {
    const s = m.index + m[0].length; let e = s;
    for (let d = 0; e < f.src.length; e++) { const c = f.src[e]; if (c === '\\') { e++; continue; } if (c === '$' && f.src[e + 1] === '{') { d++; e++; continue; } if (c === '}' && d) { d--; continue; } if (c === '`' && !d) break; }
    if (e >= f.src.length) continue;
    const body = blankExpr(f.src.slice(s, e));
    const global = /createGlobalStyle/.test(m[0]), before = ats.length;
    const r = parseCss('._{' + body + '}', s - 3, true, ats).map(x => ({ ...x, sels: x.sels.map(y => y.replace(/^\._/, '&')), sel: x.sel.replace(/(^|, )\._/g, '$1&') }));
    tag(r, !global); ats.slice(before).forEach(a => a.comp = !global); out.push(...r);
  }
  return f.css = out;
}
const EMAIL = /(^|[\\/])(e-?mails?|mail-templates|newsletters?)[\\/]/i;
const allCss = files.flatMap(f => cssOf(f).filter(r => !/\\/.test(r.sel)).map(r => ({ ...r, f })));   // \[ \: selectors are compiled utility classes; the markup is checked instead
const allAts = files.flatMap(f => (f.ats || []).map(a => ({ ...a, f }))).filter(a => !EMAIL.test(a.f.file));
const compound = s => s.split(/\s*[\s>+~]\s*/).pop() || '';
const keyTokens = s => [...s.matchAll(/\.[\w-]+|\[[\w-]+(?:=["']?[\w-]+["']?)?\]|^\w+|(?<=[\s>+~])\w+/g)].map(m => m[0]);
const markup = files.filter(f => !f.style);
/* class strings in markup: class="…", className="…", className={`…`}, cn("…", …), clsx(…), cva(…) */
function* classStrings(f) {
  for (const m of f.src.matchAll(/\b(?:class|className|:class)\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\s*`([^`]*)`)/g)) yield { s: m[1] ?? m[2] ?? m[3] ?? '', at: m.index };
  for (const m of f.src.matchAll(/\b(?:cn|clsx|cx|classNames|twMerge|cva|tv)\(\s*/g)) {
    let depth = 0, k = m.index + m[0].length - 1;
    for (; k < f.src.length && k - m.index < 3000; k++) { const c = f.src[k]; if (c === '(') depth++; else if (c === ')' && --depth === 0) break; }
    const inner = f.src.slice(m.index, k);
    yield { s: [...inner.matchAll(/"([^"]*)"|'([^']*)'|`([^`]*)`/g)].map(x => x[1] ?? x[2] ?? x[3]).join(' '), at: m.index };
  }
}

// ---------- project facts (per package, the nearest package.json) ----------
const roots = new Map();
const rootOf = file => { let d = path.dirname(path.resolve(file)); const seen = [];
  while (true) { if (roots.has(d)) break; seen.push(d); if (fs.existsSync(path.join(d, 'package.json')) || path.dirname(d) === d) { roots.set(d, d); break; } d = path.dirname(d); }
  const r = roots.get(d); seen.forEach(x => roots.set(x, r)); return r; };
files.forEach(f => f.root = rootOf(f.file));
const fact = test => { const by = new Set(); for (const f of files) if (test(f)) by.add(f.root); return f => by.has(f.root ?? rootOf(f.file)); };
const twVersion = root => { for (let d = root; ; d = path.dirname(d)) { const p = pkgs.find(x => x.dir === d); const v = p && ({ ...p.json.dependencies, ...p.json.devDependencies }.tailwindcss); if (v) return v; if (path.dirname(d) === d) return null; } };
const tw = pkgs.map(p => ({ ...p.json.dependencies, ...p.json.devDependencies }.tailwindcss)).find(Boolean);
const twMajorMinor = v => { const m = String(v || '').match(/(\d+)\.(\d+)/); return m ? +m[1] + +m[2] / 100 : 0; };
const containerDecl = fact(f => cssOf(f).some(r => /(^|;)\s*container(-type)?\s*:/.test(r.body)) || !f.style && (/(?:class|className)[^>]{0,400}[\s"'`{]@container(?:\/[\w-]+)?[\s"'`}]|containerType\s*:|container-type/.test(f.src)));
const containerNames = new Set(allCss.flatMap(r => [...r.body.matchAll(/(?:^|;)\s*container(?:-name)?\s*:\s*([\w-]+(?:\s+[\w-]+)*)\s*(?:\/|;|$)/g)].flatMap(m => m[1].split(/\s+/))));
files.filter(f => !f.style).forEach(f => { for (const m of f.src.matchAll(/@container\/([\w-]+)/g)) containerNames.add(m[1]); for (const m of f.src.matchAll(/containerName\s*:\s*["']([\w-]+)/g)) containerNames.add(m[1]); });
const dvhIn = fact(f => /\d(dvh|svh|lvh)\b|\b(h|min-h|max-h)-(dvh|svh|lvh)\b|fill-available|var\(--(app-)?vh\b|--rs-vh|innerHeight/.test(f.src));
const COVER = /viewport-fit\s*=\s*cover|viewportFit\s*:\s*["']cover/;
const coverIn = fact(f => !f.style && COVER.test(f.src));
const insetIn = fact(f => /env\(\s*safe-area-inset|safe-area-inset|\bp[bt]?-safe\b|\bsafe-area\b|SafeArea/.test(f.src));
const metaIn = fact(f => !f.style && /<meta[^>]+name=["']viewport|export\s+const\s+viewport\b|generateViewport/.test(f.src));
const anyContainer = files.some(containerDecl), anyDvh = files.some(dvhIn), anyCover = files.some(coverIn), anyInset = files.some(insetIn);

// ---------- findings ----------
const found = [];
const add = (rule, f, idx, sure, snippet, msg) => found.push({ rule, file: f.file, line: idx < 0 ? 0 : lineAt(f, idx), sure, snippet: clip(snippet), msg });
const WIDTHQ = /\(\s*(?:min-|max-)?width\s*:|\(\s*[\d.]+\s*(?:px|em|rem)\s*[<>]=?\s*width|\bwidth\s*[<>]=?\s*[\d.]/;
const PXWIDTH = /(?:(?:min-|max-)?width\s*:\s*|width\s*[<>]=?\s*|[<>]=?\s*width\s*)\s*([\d.]+)px|([\d.]+)px\s*[<>]=?\s*width/;
const HOVERMEDIA = /hover\s*:\s*hover|any-hover\s*:\s*hover|pointer\s*:\s*fine/;

// 1. component-media: components that ask the viewport instead of their container
if (on('component-media')) {
  const perFile = new Map();
  for (const a of allAts) {
    if (!/^@media/.test(a.pre) || !WIDTHQ.test(a.pre) || !a.comp) continue;
    const px = a.pre.match(PXWIDTH);
    (perFile.get(a.f) ?? perFile.set(a.f, []).get(a.f)).push({ a, px: !!px });
  }
  for (const [f, list] of perFile) for (const { a, px } of list)
    add('component-media', f, a.at, px, a.pre, px
      ? `a component's styles ask the viewport's width, in px. The same component in a side panel, a dialog or a grid cell gets the phone layout at the wrong time (or never), and px media queries ignore the user's text size. Put container-type: inline-size (named) on its wrapper and write @container <name> (width < …rem) at the width its own content needs (measure(el)).`
      : `a component's styles ask the viewport's width. It changes shape with the window, not with the room it actually has (a side panel, a dialog, a grid cell). Use a named container and @container (width < …rem) at the width its content needs.`);
  for (const f of markup) {
    if (!COMPONENT_DIR.test(f.file) && !/\.(vue|svelte)$/.test(f.ext)) continue;
    for (const m of f.src.matchAll(/\b(useMediaQuery|matchMedia|useBreakpointValue|useMedia)\(\s*["'`]?\(?\s*(?:min-|max-)?width\s*:\s*([\d.]+)px/g))
      add('component-media', f, m.index, false, m[0], `a component that decides its layout from the window's width in JS (${m[1]}). It renders the wrong shape inside a narrow panel, flips on hydration (the server has no window), and doesn't follow a container that resizes. Use a container query in CSS, or adapt(el, points) / a ResizeObserver on its own wrapper.`);
  }
}

// 2. breakpoints: overlapping ranges, px media queries on the page, layout from the user agent or innerWidth
if (on('breakpoints')) {
  const byRoot = new Map();
  for (const a of allAts) {
    if (!/^@media/.test(a.pre)) continue;
    const r = byRoot.get(a.f.root) ?? byRoot.set(a.f.root, { min: new Map(), max: new Map() }).get(a.f.root);
    for (const m of a.pre.matchAll(/(min|max)-width\s*:\s*([\d.]+)px/g)) { const map = r[m[1]]; if (!map.has(+m[2])) map.set(+m[2], a); }
  }
  for (const [, r] of byRoot) for (const [v, a] of r.max) if (r.min.has(v)) {
    const b = r.min.get(v);
    add('breakpoints', a.f, a.at, true, `${a.pre}  ·  ${b.pre}`, `max-width: ${v}px and min-width: ${v}px both match at exactly ${v} px, so at that width both layouts apply at once (a window, a zoom level or a device can land on it). Use range syntax: (width < ${v / 16}em) and (width >= ${v / 16}em).`);
  }
  const pageMq = new Map();
  for (const a of allAts) if (/^@media/.test(a.pre) && !a.comp && PXWIDTH.test(a.pre)) (pageMq.get(a.f) ?? pageMq.set(a.f, []).get(a.f)).push(a);
  for (const [f, list] of pageMq) for (const a of list)
    add('breakpoints', f, a.at, false, a.pre, 'a px media query: it ignores the user\'s default text size (someone with 20 px text gets the wide layout with no room for it). Write it in em with range syntax, (width >= 48em), and check that the number is where the content breaks, not a device width.');
  for (const f of markup) {
    for (const m of f.src.matchAll(/navigator\.userAgent[^;\n]{0,120}?(iPhone|iPad|Android|Mobi|Mobile|BlackBerry|Opera Mini)|\/[^/\n]{0,60}(iPhone|Android|Mobi)[^/\n]{0,60}\/i?\.test\(\s*(navigator\.userAgent|ua|userAgent)/g)) {
      const name = f.src.slice(Math.max(0, f.src.lastIndexOf('\n', m.index)), m.index).match(/(\w+)\s*[:=]\s*(?:\(\)\s*=>\s*)?[^=]*$/)?.[1] ?? '';
      if (/mac|ios|apple|safari|firefox|chrome|webkit|windows|linux|platform|browser|bot|crawler/i.test(name)) continue;   // platform checks (shortcut labels, browser bugs), not layout
      add('breakpoints', f, m.index, /mobile|phone|tablet|touch|small|device|handheld/i.test(name), m[0], 'layout or behaviour decided from the user agent. Tablets, foldables, desktop browsers in a narrow window and "request desktop site" all get it wrong. Use container or media queries for layout and (hover) / (pointer) media features for input.');
    }
    for (const m of f.src.matchAll(/["']ontouchstart["']\s+in\s+(window|document)|navigator\.maxTouchPoints\s*>\s*0|\bisTouchDevice\b\s*=/g))
      add('breakpoints', f, m.index, false, m[0], 'touch detected once from the device. A laptop with a touch screen has both; a tablet with a trackpad has both. Use matchMedia("(pointer: coarse)") / "(any-pointer: coarse)" and "(hover: hover)", and follow their change events (modality()).');
    for (const m of f.src.matchAll(/\b(?:const|let|var)\s+(is(?:Mobile|Tablet|Desktop|Small|Phone)\w*)\s*=\s*[^;\n]{0,60}?(?:window\.)?innerWidth\s*[<>]=?\s*(\d+)/g))
      add('breakpoints', f, m.index, false, m[0], `${m[1]} from window.innerWidth: read once, it doesn't follow a resize or rotation, it's wrong during server rendering, and it describes the window, not the room the component has. Use CSS (container or media queries); in JS, adapt() or matchMedia with a change listener.`);
  }
}

// 3. viewport-height: 100vh on phones
if (on('viewport-height')) {
  for (const r of allCss) {
    for (const m of r.body.matchAll(/(?:^|;)\s*((?:min-|max-)?height|block-size|min-block-size)\s*:\s*([^;]*\b100vh\b[^;]*)/g)) {
      if (/var\(--/.test(m[2]) || /dvh|svh|lvh|fill-available|var\(--/.test(r.body.replace(m[0], ''))) continue;   // a JS-set variable, or a modern unit after it
      if (/print/.test(r.media)) continue;
      const max = /^max-/.test(m[1]);
      add('viewport-height', r.f, r.at, !max, `${r.sel} { ${m[1]}: ${m[2].trim()} }`, max
        ? 'max-height: 100vh is the tallest viewport on a phone (toolbars hidden), so a sheet or dialog this tall has its bottom under the browser\'s toolbar and the keyboard. Use max-height: 100dvh (after the 100vh fallback).'
        : `${m[1]}: 100vh on a phone is the tallest viewport (toolbars hidden): the bottom ~80–150 px start under Safari's or Chrome's toolbar, and the keyboard covers the rest. Add ${m[1]}: 100dvh after it (app shells, chat, checkout) or 100svh (heroes), keeping 100vh as the fallback line.`);
    }
  }
  for (const f of markup) {
    for (const { s, at } of classStrings(f)) {
      const m = s.match(/(?:^|\s)((?:min-|max-)?h-screen)(?=\s|$)/); if (!m) continue;
      if (/\b(?:min-|max-)?h-(dvh|svh|lvh)\b|supports-\[height:100dvh\]/.test(s)) continue;
      const v = twMajorMinor(twVersion(f.root));
      add('viewport-height', f, at, m[1] !== 'max-h-screen', m[1], `${m[1]} is 100vh: on a phone its bottom starts under the browser toolbar and stays under the keyboard. ${v >= 3.04 || !v ? `Use ${m[1].replace('screen', 'dvh')} (app shells, chat, checkout) or ${m[1].replace('screen', 'svh')} (heroes)` : `Upgrade to Tailwind 3.4+ for ${m[1].replace('screen', 'dvh')}, or add [height:100dvh] after it`}.`);
    }
    for (const m of f.src.matchAll(/\b(height|minHeight|maxHeight)\s*:\s*["'`](?:calc\()?100vh[^"'`]*["'`]/g))
      add('viewport-height', f, m.index, m[1] !== 'maxHeight', m[0], 'an inline 100vh: on a phone the bottom of this box is under the toolbar and the keyboard. Use "100dvh" (or "100svh" for a hero).');
    for (const m of f.src.matchAll(/\.style\.(height|minHeight)\s*=\s*[^;\n]*innerHeight/g))
      add('viewport-height', f, m.index, false, m[0], 'a height copied from window.innerHeight: right only until the toolbar moves or the keyboard opens, unless it is updated on visualViewport resize. Use 100dvh, or viewport()\'s --rs-vvh, which follows both.');
  }
}

// 4. hover-only: revealed or opened only on hover, so touch never sees it
if (on('hover-only')) {
  const touchShows = allCss.some(r => /hover\s*:\s*none|pointer\s*:\s*coarse|any-pointer\s*:\s*coarse/.test(r.media) && /opacity\s*:\s*1|visibility\s*:\s*visible|display\s*:\s*(?!none)/.test(r.body));
  const hidden = new Map();
  for (const r of allCss) if (/(^|;)\s*(opacity\s*:\s*0(\.0+)?\s*(;|$|!)|visibility\s*:\s*hidden|display\s*:\s*none)/.test(r.body) && !/:hover|:focus|\[open\]|\[data-state|aria-expanded|\.(is-)?(open|active|show|visible)\b/.test(r.sel))
    for (const s of r.sels) for (const t of keyTokens(compound(s))) if (t.length > 2) (hidden.get(t) ?? hidden.set(t, []).get(t)).push(r);
  const REVEAL = /(^|;)\s*(opacity\s*:\s*(1|\.?[5-9])|visibility\s*:\s*visible|display\s*:\s*(?!none)[\w-]+|pointer-events\s*:\s*auto|max-height\s*:\s*(?!0)[\d.]+)/;
  for (const r of allCss) {
    const hovered = r.sels.filter(s => /:hover\b/.test(s) && /:hover[^\s>+~]*\s*[>\s+~]\s*\S/.test(s));
    if (!hovered.length || !REVEAL.test(r.body)) continue;
    const toks = hovered.flatMap(s => keyTokens(compound(s))).filter(t => t.length > 2 && !/^(div|span|a|svg|path|img|li|ul|button|p)$/.test(t));
    if (!toks.length || toks.every(t => /resiz|handle|grip|drag|tooltip|tip\b|scrollbar/i.test(t))) continue;
    const hide = toks.flatMap(t => hidden.get(t) || []).find(h => h.f.root === r.f.root);
    if (!hide || HOVERMEDIA.test(hide.media) || /\(hover\s*:\s*none\)|pointer\s*:\s*coarse/.test(hide.media)) continue;   // hidden only where a pointer can hover: fine
    const focus = allCss.some(x => /:focus-within|:focus-visible|:focus\b/.test(x.sel) && x.sels.some(s => toks.some(t => compound(s).includes(t))));
    add('hover-only', r.f, r.at, !touchShows, `${hovered[0]} { ${clip(r.body)} }`, `revealed only on hover. A phone or tablet has no hover, so it never appears${focus ? '' : ', and keyboard focus never reveals it either'}. Hide it only inside @media (hover: hover) and (pointer: fine) and reveal it on :hover${focus ? '' : ' and :focus-within'}; elsewhere it's visible at rest.`);
  }
  for (const f of markup) {
    for (const { s, at } of classStrings(f)) {
      const m = s.match(/(?:^|\s)(opacity-0|invisible|hidden)(?=\s|$)/), r = s.match(/(?:^|\s)((?:group|peer)-hover(?:\/[\w-]+)?|hover):(opacity-100|visible|flex|block|inline-flex|inline-block|grid)(?=\s|$)/);
      if (!m || !r) continue;
      if (/\[@media\(hover:none\)\]:|pointer-coarse:|\[@media\(pointer:coarse\)\]:|touch:|can-hover:|hover-none:|\[@media\(hover:hover\)[^\s]*:(opacity-0|invisible|hidden)|pointer-fine:(opacity-0|invisible|hidden)|(sm|md|lg):(opacity-0|invisible|hidden)/.test(s)) continue;
      if (/resize|cursor-(col|row|ew|ns)-resize|pointer-events-none|-z-\d|blur-|bg-gradient|shadow-/.test(s) && !/button|btn/i.test(s)) continue;   // handles, glows and decoration
      const open = f.src.lastIndexOf('<', at), tag = f.src.slice(open, open + 60).match(/^<([\w.]+)/)?.[1] ?? '';
      if (/^(svg|path|g|line|polyline|polygon|circle|rect|img|Image)$|Icon$|Arrow|Chevron|Logo|Illustration/.test(tag) || /aria-hidden/.test(f.src.slice(open, at + 400).split('>')[0])) continue;   // a decorative reveal: nothing is lost on touch
      const focus = /(group-|peer-)?focus-within:|(group-|peer-)?focus-visible:|group-has-\[:focus|data-\[state=open\]:/.test(s);
      add('hover-only', f, at, true, `${m[1]} … ${r[1]}:${r[2]}`, `hidden until ${r[1] === 'hover' ? 'it is' : 'its group is'} hovered. Touch screens have no hover, so it stays hidden${focus ? '' : ', and keyboard focus never shows it'}. Hide it only where a pointer can hover ([@media(hover:hover)_and_(pointer:fine)]:opacity-0) and add ${r[1].startsWith('peer') ? 'peer' : 'group'}-focus-within:opacity-100.`);
    }
    for (const m of f.src.matchAll(/<([\w.]+)\b/g)) {
      if (!/onMouse(Enter|Over)|@mouse(enter|over)|on:mouse(enter|over)|\(mouse(enter|over)\)/.test(f.src.slice(m.index, m.index + 600))) continue;
      const t = tagAt(f.src, m.index);
      const hov = t.attrs.match(/(?:onMouse(?:Enter|Over)|@mouse(?:enter|over)(?:\.\w+)*|v-on:mouse(?:enter|over)|on:mouse(?:enter|over)|\(mouse(?:enter|over)\))\s*=\s*(?:\{([^}]*)\}|"([^"]*)")/);
      if (!hov) continue;
      const body = hov[1] ?? hov[2] ?? '';
      const opens = /set\w*(Open|Show|Visible|Expanded|Menu|Dropdown|Popover|Submenu)\w*\(\s*(true|!)|\b(open|show|toggle|expand)(Menu|Dropdown|Popover|Panel|Submenu)?\(|\b(is)?(open|show|visible|expanded)\s*=\s*true/i.test(body) && !/(show|set)\w*(Hover|Highlight|Preview|Indicator)/i.test(body);
      const hoverState = !opens && /set\w*Hover\w*\(\s*true|hovered\s*=\s*true/i.test(body);
      if (!opens && !hoverState) continue;
      const other = /onClick|onFocus|onPointerDown|onTouchStart|onKeyDown|@click|@focus|v-on:click|on:click|on:focus|\(click\)|\(focus\)/.test(t.attrs);
      if (other) continue;
      if (/Tooltip|tooltip|title/.test(t.name + body)) continue;                     // tooltips: hover-intent's lane
      add('hover-only', f, m.index, opens, `<${t.name} ${clip(hov[0])}>`, opens
        ? 'something opens on mouseenter and nothing else: touch never fires a hover that sticks, keyboard users never trigger it. Open it on click or tap (and Enter/Space) as well; hover may open it sooner with a fine pointer.'
        : 'a hover state kept in JS: whatever renders only while it is true never renders on touch, and keyboard focus doesn\'t set it. If it shows controls or information (not just a highlight), show them at rest on touch ((hover: none)) and on focus-within.');
    }
  }
}

// 5. fixed-width: layout blocks that scroll sideways on a phone
if (on('fixed-width')) {
  const MEDIA_SKIP = /\b(img|video|canvas|svg|iframe|table|thead|tbody|tr|td|th|col|pre|code|textarea|select|option|::?before|::?after|::?-webkit-|kbd)\b|chart|map|editor|canvas|scroll|carousel|slide|track|marquee|tooltip|popover|toast|print|swatch|icon|logo|avatar|thumb/i;
  const guarded = body => /max-(width|inline-size)\s*:\s*(100%|\d+(\.\d+)?(vw|%)|calc\(\s*100(vw|%)|min\(|none)/.test(body) || /(^|;)\s*width\s*:\s*(min|clamp)\(/.test(body);
  /* selectors that are capped somewhere (max-width: 100%, min(), a narrower override in a max-width query) */
  const capped = new Set();
  for (const r of allCss) if (guarded(r.body) || /max-width|width\s*<|<=?\s*width/.test(r.media) && /(^|;)\s*(width|min-width|inline-size)\s*:/.test(r.body)) for (const x of r.sels) capped.add(r.f.root + '|' + x.trim());
  for (const r of allCss) {
    if (EMAIL.test(r.f.file)) continue;
    if (/min-width|width\s*>|>\s*=?\s*width|print/.test(r.media) || /min-width|width\s*>|>=?\s*width/.test(r.cont)) continue;
    for (const m of r.body.matchAll(/(?:^|;)\s*(width|min-width|inline-size|min-inline-size)\s*:\s*([\d.]+)px\s*(?:!important)?\s*(?=;|$)/g)) {
      const v = +m[2], min = /^min-/.test(m[1]);
      if (v <= 320 || (guarded(r.body) || r.sels.every(x => capped.has(r.f.root + '|' + x.trim()))) && !min) continue;
      if (r.sels.every(s => MEDIA_SKIP.test(s))) continue;
      const page = r.sels.some(s => /^(html|body|#root|#__next|#app|main|\.app|\.page|\.layout|\.wrapper|\.container|\.main)$/i.test(s.trim()));
      const placed = /(^|;)\s*position\s*:\s*(absolute|fixed)/.test(r.body);           // decoration or an overlay: look at it
      const sure = page || !placed && v >= (min ? 400 : 480);
      add('fixed-width', r.f, r.at, sure, `${r.sel} { ${m[1]}: ${m[2]}px }`, `${m[1]}: ${v}px ${min ? 'never shrinks' : 'is wider than every phone'} (${v} > 320–430 CSS px): the page scrolls sideways${page ? ' on every phone' : ''} and fails reflow at 320 px (WCAG 1.4.10). ${min ? 'Drop the min-width, or apply it only above that width (@media (width >= …em))' : `Use max-${m[1].replace(/^min-/, '')}: ${v}px with width: 100%, or ${m[1]}: min(100%, ${v / 16}rem)`}.`);
    }
    const g = r.body.match(/(?:^|;)\s*grid-template-columns\s*:\s*([^;]+)/);
    if (g && !/fr|%|auto|minmax|min\(|fit-content|repeat\(\s*auto-(fit|fill)|var\(/.test(g[1])) {
      const sum = [...g[1].matchAll(/([\d.]+)px/g)].reduce((s, x) => s + +x[1], 0);
      if (sum > 480) add('fixed-width', r.f, r.at, false, `${r.sel} { grid-template-columns: ${g[1].trim()} }`, `a grid of fixed px columns (${sum}px in total) with no query around it: on a phone it overflows. Make one track flexible (minmax(0, 1fr)) and change the template at the container's measured breakpoint.`);
    }
  }
  for (const f of markup) {
    for (const { s, at } of classStrings(f)) for (const m of s.matchAll(/(?:^|\s)((min-)?w-\[(\d+)px\])(?=\s|$)/g)) {
      const v = +m[3]; if (v <= 320) continue;
      if (/(?:^|\s)max-w-(full|screen|\[(100%|\d+vw|calc)[^\]]*\])|(?:^|\s)(?:sm|md|lg|xl|2xl|@\w*):/.test(s) && !m[2]) continue;
      if (EMAIL.test(f.file)) continue;
      const open = f.src.lastIndexOf('<', at), tag = f.src.slice(open, open + 60).match(/^<([\w.]+)/)?.[1] ?? '';
      const placed = /(?:^|\s)(absolute|fixed|pointer-events-none|-?translate-x-|-?left-1\/2|inset-)/.test(s)   // a decorative layer, usually clipped by its parent
        || /^(img|Image|svg|video|canvas|iframe|picture)$/.test(tag) || /nav|menu|popover|dropdown|tooltip|mega/i.test(path.dirname(path.relative(process.cwd(), f.file)) + ' ' + tag);   // media, or a desktop-only menu panel
      add('fixed-width', f, at, !placed && v >= (m[2] ? 400 : 480), m[1], `${m[1]} is wider than a phone (320–430 CSS px): the page scrolls sideways. Use w-full max-w-[${v}px], or apply it from a breakpoint up (md:${m[1]}).`);
    }
    for (const m of f.src.matchAll(/style\s*=\s*\{\{[^}]*?\b(width|minWidth)\s*:\s*["']?(\d{3,4})(?:px)?["']?/g)) {
      const v = +m[2]; if (v <= 400) continue;
      add('fixed-width', f, m.index, false, m[0], `an inline ${m[1]} of ${v}px: on a phone this box is wider than the screen. Use maxWidth with width: "100%", or set it in CSS above a breakpoint.`);
    }
  }
}

// 6. fluid-type: vw-only sizes that don't zoom, clamps that can't reach 200%, inputs that make iOS zoom
if (on('fluid-type')) {
  const px = v => { const m = String(v).trim().match(/^([\d.]+)(px|rem|em)$/); return m ? +m[1] * (m[2] === 'px' ? 1 : 16) : null; };
  const steps = new Map();
  for (const r of allCss) {
    const fs_ = r.body.match(/(?:^|;)\s*font-size\s*:\s*([^;]+)/); if (!fs_) continue;
    const v = fs_[1].trim();
    if (/^[\d.]+(vw|vh|vmin|vmax|cqi|cqw)$/.test(v) || /^calc\([^)]*\d(vw|vmin|cqi)[^)]*\)$/.test(v) && !/rem|em|px/.test(v))
      add('fluid-type', r.f, r.at, true, `${r.sel} { font-size: ${v} }`, `font-size in ${v.match(/vw|vh|vmin|vmax|cqi|cqw/)[0]} only: zooming in halves the CSS width, so this text gets smaller when the user asks for it bigger (WCAG 1.4.4), and it has no floor on a phone. Use clamp(min rem, intercept rem + slope vw, max rem): fluid(min, max).`);
    const c = v.match(/^clamp\(\s*([^,]+),\s*([^,]+),\s*([^)]+(?:\)[^)]*)?)\)$/);
    if (c) {
      if (/vw|vmin|cqi/.test(c[2]) && !/rem|em|px/.test(c[2]))
        add('fluid-type', r.f, r.at, true, `${r.sel} { font-size: ${v} }`, `the middle of this clamp() is ${c[2].trim()} alone: between the min and the max, zoom doesn't change it, so at 200% the text only grows when it hits the max. Add a rem intercept: ${'fluid(min, max)'} prints clamp(1rem, 0.9022rem + 0.4348vw, 1.25rem) for 16 → 20 px.`);
      const lo = px(c[1]), hi = px(c[3]);
      if (lo && hi && hi / lo > 2.5)
        add('fluid-type', r.f, r.at, false, `${r.sel} { font-size: ${v} }`, `max is ${(hi / lo).toFixed(1)}× min: with a rem + vw clamp, text can only be guaranteed to reach 200% under zoom when max ≤ 2.5 × min. Raise the min (≥ ${Math.ceil(hi / 2.5)}px), or step it at a breakpoint.`);
    }
    if (r.media && WIDTHQ.test(r.media) && !/clamp|var\(/.test(v)) for (const s of r.sels) (steps.get(r.f.root + '|' + s) ?? steps.set(r.f.root + '|' + s, []).get(r.f.root + '|' + s)).push(r);
    if (r.sels.some(s => /^(input|textarea|select)(\[[^\]]*\])?(:not\([^)]*\))*$|(^|\s)(input|textarea|select)$/.test(compound(s).trim()) || /\.(input|text-?field|textarea|form-control|search-input)\b/i.test(compound(s)))) {
      const size = px(v);
      if (size && size < 16 && !/min-width|width\s*>|>\s*=?\s*width|pointer\s*:\s*fine|hover\s*:\s*hover/.test(r.media))
        add('fluid-type', r.f, r.at, false, `${r.sel} { font-size: ${v} }`, `a ${size}px field: iOS Safari zooms the whole page when a field under 16 px gets focus, and doesn't zoom back. Use 16 px on touch (font-size: max(16px, 1em) under @media (pointer: coarse)), or 16 px everywhere; never maximum-scale=1.`);
    }
  }
  for (const [, list] of steps) if (list.length >= 3)
    add('fluid-type', list[0].f, list[0].at, false, `${list[0].sel} { font-size } in ${list.length} media queries`, `this font size steps through ${list.length} media queries, so it jumps at each one and is wrong between them. One clamp() between the narrowest and widest size replaces all of them (typeScale() for a whole scale).`);
  for (const f of markup) for (const m of f.src.matchAll(/<(input|textarea|select|Input|Textarea|SelectTrigger)\b/g)) {
    const t = tagAt(f.src, m.index), cls = (t.attrs.match(/class(?:Name)?\s*=\s*(?:"([^"]*)"|'([^']*)'|\{[^}]*?["'`]([^"'`]*)["'`])/) || [])
      .slice(1).find(Boolean) || '';
    if (/(?:^|\s)text-(xs|sm|\[1[0-5]px\])(?=\s|$)/.test(cls) && !/(?:^|\s)text-(base|\[16px\]|lg)(?=\s|$)/.test(cls) && !/(?:^|\s)(?:sm|md|lg):text-/.test(cls))
      add('fluid-type', f, m.index, false, `<${t.name} class="${clip(cls)}">`, 'a field set in text-sm or smaller: iOS zooms the page when it gets focus. Use text-base md:text-sm (16 px on phones, the UI size on desktop).');
  }
}

// 7. safe-area: viewport-fit=cover with nothing padded, bars on the home indicator
if (on('safe-area')) {
  for (const f of markup) {
    const m = f.src.match(COVER); if (!m) continue;
    if (!insetIn(f)) add('safe-area', f, m.index, !anyInset, m[0], 'viewport-fit=cover lets the page draw under the notch, the Dynamic Island and the home indicator, and nothing in this package pads for them (env(safe-area-inset-*)): headers sit under the status bar, bottom bars under the home indicator. Pad with max(<design padding>, env(safe-area-inset-…)), or drop viewport-fit=cover.');
  }
  const BAR = /bar|nav|footer|toolbar|tab|dock|composer|action|cta|bottom|sticky|fab|sheet|drawer/i;
  for (const r of allCss) {
    if (!coverIn(r.f)) continue;
    if (!/(^|;)\s*position\s*:\s*(fixed|sticky)/.test(r.body) || !/(^|;)\s*(bottom\s*:\s*0|inset\s*:[^;]*\b0(px)?\s*;?$|inset-block-end\s*:\s*0)/.test(r.body)) continue;
    if (/safe-area|env\(/.test(r.body)) continue;
    add('safe-area', r.f, r.at, r.sels.some(s => BAR.test(s)), `${r.sel} { ${clip(r.body)} }`, 'a bar fixed to the bottom with viewport-fit=cover and no safe-area padding: on a Face ID iPhone its content sits on the home indicator (34 px in portrait). Add padding-bottom: max(<its padding>, env(safe-area-inset-bottom)), and grow its height by the inset rather than shrinking its content.');
  }
  for (const f of markup) if (coverIn(f)) for (const { s, at } of classStrings(f)) {
    if (!/(?:^|\s)(fixed|sticky)(?=\s)/.test(s) || !/(?:^|\s)(bottom-0|inset-x-0 bottom-0|inset-0)(?=\s|$)/.test(s) || /safe|env\(/.test(s)) continue;
    add('safe-area', f, at, /(?:^|\s)bottom-0/.test(s), 'fixed … bottom-0', 'a bottom bar with viewport-fit=cover and no safe-area padding: it sits on the home indicator. Add pb-[max(12px,env(safe-area-inset-bottom))].');
  }
  for (const f of files) {
    if (coverIn(f) || !metaIn(f)) continue;
    const m = f.src.match(/env\(\s*safe-area-inset-\w+/); if (!m) continue;
    add('safe-area', f, m.index, false, m[0], 'env(safe-area-inset-*) without viewport-fit=cover in this package\'s viewport meta: the insets are always 0 and the browser letterboxes the page instead. Add viewport-fit=cover to the meta (and keep the padding).');
  }
}

// 8. viewport-meta: zoom blocked, a fixed width, or no meta at all
if (on('viewport-meta')) for (const f of markup) {
  for (const m of f.src.matchAll(/<meta\b[^>]*name\s*=\s*["']viewport["'][^>]*>/gi)) {
    const content = (m[0].match(/content\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\s*["'`]([^"'`]*))/) || []).slice(1).find(x => x != null) ?? '';
    if (/user-scalable\s*=\s*(no|0)\b|maximum-scale\s*=\s*1(\.0+)?\b/.test(content))
      add('viewport-meta', f, m.index, true, content, 'this viewport blocks zoom (user-scalable=no / maximum-scale=1). People with low vision can\'t enlarge the page (WCAG 1.4.4); Android honours it. Remove both. If it was added to stop iOS zooming into fields, make the fields 16 px instead; if a canvas handles its own pinch, put touch-action: none on the canvas, not on the page.');
    if (/(^|[,\s])width\s*=\s*\d+/.test(content))
      add('viewport-meta', f, m.index, true, content, 'a fixed layout width in the viewport meta: phones render the page at that width and shrink it, so text is tiny and nothing responsive ever applies. Use width=device-width, initial-scale=1.');
    else if (!/width\s*=\s*device-width/.test(content) && content)
      add('viewport-meta', f, m.index, true, content, 'no width=device-width: phones lay the page out at 980 px and zoom it out. Use width=device-width, initial-scale=1 (plus viewport-fit=cover if you pad for the safe areas).');
  }
  for (const m of f.src.matchAll(/(?:export\s+const\s+viewport[^=]*=\s*\{|generateViewport[\s\S]{0,200}?return\s*\{)([\s\S]{0,400}?)\}/g)) {
    if (/maximumScale\s*:\s*1\b|userScalable\s*:\s*false/.test(m[1]))
      add('viewport-meta', f, m.index, true, clip(m[0]), 'Next.js viewport with maximumScale: 1 or userScalable: false: zoom is blocked for everyone (WCAG 1.4.4). Remove them; make fields 16 px if the goal was to stop iOS zooming into inputs.');
  }
  if (/\.html?$/.test(f.ext) && /<html\b/i.test(f.src) && /<head\b/i.test(f.src) && !/name\s*=\s*["']viewport/i.test(f.src) && !/\{\{|<%|\{%/.test(f.src))
    add('viewport-meta', f, f.src.search(/<head\b/i), true, '<head> without a viewport meta', 'an HTML page with no viewport meta: phones render it at 980 px wide and zoom out, so every media query and container query below 980 px is ignored. Add <meta name="viewport" content="width=device-width, initial-scale=1">.');
}

// 9. container: queries that can never match, containers that collapse
if (on('container')) {
  for (const a of allAts) {
    if (!/^@container/.test(a.pre)) continue;
    const name = a.pre.match(/^@container\s+([a-zA-Z_][\w-]*)\s*(?=\(|and|not)/)?.[1];
    if (name && !/^(not|style|scroll-state)$/.test(name) && !containerNames.has(name))
      add('container', a.f, a.at, true, a.pre, `@container ${name} queries a container nobody declares (no container-name: ${name} or container: ${name} / inline-size): it never matches, so the narrow layout never applies. Declare it on the component's wrapper.`);
    else if (!name && !containerDecl(a.f))
      add('container', a.f, a.at, true, a.pre, '@container with no container-type anywhere in this package: with no container ancestor the query never matches. Put container-type: inline-size (and a name) on the component\'s wrapper, not on the element you restyle.');
  }
  for (const r of allCss) {
    const m = r.body.match(/(?:^|;)\s*container(?:-type)?\s*:\s*(?:[\w-]+\s*\/\s*)?size\b/);
    if (m && !/(^|;)\s*(height|block-size|min-height|inset|aspect-ratio|flex\s*:\s*1|flex-grow)\s*:/.test(r.body))
      add('container', r.f, r.at, false, `${r.sel} { ${m[0].replace(/^[;\s]+/, '')} }`, 'container-type: size contains the height too: unless the height is set from outside (a fixed height, a flex or grid track), the box collapses to 0 px tall. Use inline-size unless you query the height.');
  }
}

// ---------- report ----------
const sure = found.filter(x => x.sure).length, unsure = found.filter(x => !x.sure).length;
if (opt.json) {
  console.log(JSON.stringify({ files: files.length, containerQueries: anyContainer, dvh: anyDvh, viewportFitCover: anyCover, safeAreaInsets: anyInset, tailwind: tw || null, findings: found }, null, 2));
} else {
  console.log(`Scanned ${files.length} files, ${allAts.length} media/container queries.  container queries: ${anyContainer ? 'yes' : 'no'} · dvh/svh: ${anyDvh ? 'yes' : 'no'} · viewport-fit=cover: ${anyCover ? 'yes' : 'no'} · safe-area insets: ${anyInset ? 'yes' : 'no'}${tw ? ` · Tailwind: ${tw}` : ''}\n`);
  for (const r of RULES) {
    const list = found.filter(x => x.rule === r).sort((a, b) => b.sure - a.sure || a.file.localeCompare(b.file) || a.line - b.line);
    if (!list.length) continue;
    console.log(`■ ${r}  ${list.filter(x => x.sure).length} ✗ · ${list.filter(x => !x.sure).length} ?`);
    const folded = new Map();
    for (const x of list) {
      const same = list.filter(y => !y.sure && !x.sure && y.file === x.file && y.msg === x.msg);
      if (!opt.all && !x.sure && same.length > 3) {
        if (folded.has(x.file + x.msg)) continue; folded.set(x.file + x.msg, 1);
        console.log(`    ? ${x.file}  ${same.length}× lines ${same.slice(0, 8).map(y => y.line).join(', ')}${same.length > 8 ? '…' : ''}`);
        console.log(`      ${x.msg}`); continue;
      }
      console.log(`    ${x.sure ? '✗' : '?'} ${x.file}${x.line ? ':' + x.line : ''}  ${x.snippet}`);
      console.log(`      ${x.msg}`);
    }
    console.log('');
  }
  console.log(`${sure} problem${sure === 1 ? '' : 's'} (✗)${unsure ? `, ${unsure} to check by eye (?)` : ''}.`);
  console.log('Heuristic: read each one in context before changing it.');
}
if (opt.check && sure) process.exit(1);
