// responsive-strategy.js — the responsive system as code: fluid type and space between two widths
// with clamp() that still zooms, the breakpoint a component's own content asks for (measured, not a
// device width), container-size names for components that JS has to render differently, layout shifts
// (sidebar → rail → tab bar, table → cards) that glide instead of snapping, the real viewport on a
// phone (dynamic height, the on-screen keyboard, safe areas) and the input in hand (hover, a fine or a
// coarse pointer). Pair it with responsive-strategy.css. Zero dependencies; the generators also run
// in Node and from the command line.
//
//   import { fluid, typeScale, spaceScale, measure, adapt, shift, viewport, modality } from "./responsive-strategy.js";
//   fluid(16, 20)                                  "clamp(1rem, 0.9022rem + 0.4348vw, 1.25rem)"  360 → 1280 px
//   fluid(16, 28, { from: 390, to: 880, unit: "cqi" })                   the same, against the container
//   typeScale({ min: [16, 1.2], max: [18, 1.25] }).css    --step--2 … --step-5, ratio grows with the width
//   spaceScale({ min: 16, max: 20 }).css           --space-3xs … --space-3xl and one-up pairs (--space-s-m)
//   measure(table).query                           "@container (width < 33.75rem)"  where it stops fitting
//   adapt(list, { cards: 0, table: 540 }, { animate: true })   data-size="table" | "cards" from its own width
//   shift(shell, () => shell.dataset.nav = "rail") keyed parts glide 320 ms to their new places
//   viewport()                                     --rs-vvh, --rs-kb (keyboard), --rs-vh fallback, [data-rs-keyboard]
//   modality()                                     [data-rs-pointer=fine|coarse|none] [data-rs-hover] [data-rs-input]
//
//   node responsive-strategy.js fluid 16 20 [--from 360 --to 1280 --unit vw]
//   node responsive-strategy.js type 16:1.2 18:1.25 [--steps -2..5]
//   node responsive-strategy.js space 16 20
//
// Animating calls return their Animation objects: pause them and set currentTime to scrub. Under
// prefers-reduced-motion nothing glides or fades; every layout still changes.

export const EASE = "cubic-bezier(.65,0,.25,1)", OUT = "cubic-bezier(.2,0,0,1)", IN = "cubic-bezier(.4,0,1,1)";
export const T = { shift: 320, fadeIn: 200, fadeOut: 160 };
/* the two axes of an arc: the leading one covers most of its distance early, the other late */
export const ARC = { lead: "cubic-bezier(.3,0,.1,1)", lag: "cubic-bezier(.75,0,.35,1)" };
/* the fluid range: the narrowest phone you design for, and where the content column stops growing */
export const RANGE = { from: 360, to: 1280 };
/* the largest max/min a rem + vw clamp() can have and still reach 200% when zoomed (WCAG 1.4.4) */
export const ZOOM_SAFE = 2.5;
export const VIEWPORT_META = "width=device-width, initial-scale=1, viewport-fit=cover";
export const VIEWPORT_META_APP = "width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content";

const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const round = (v, p = 4) => { const k = 10 ** p; const r = Math.round(v * k) / k; return Object.is(r, -0) ? 0 : r; };
const num = (v, p) => String(round(v, p));

/* ---------- units ---------- */

/** px → "1.25rem" (rem for type and space, so the user's text size scales them) */
export const rem = (px, base = 16, p = 4) => `${num(px / base, p)}rem`;
/** px → "48em" for media queries (em in a media query is the browser's default size, never the page's) */
export const em = (px, base = 16, p = 4) => `${num(px / base, p)}em`;
/** "@media (width >= 48em)" · "@media (width < 30em)" — range syntax, so 767.98 px hacks never appear */
export const media = (px, dir = ">=", base = 16) => `@media (width ${dir} ${em(px, base)})`;
/** "@container card (width < 22.5rem)" — container queries in rem, named so a nested container can't capture them */
export const container = (px, { name = "", dir = "<", base = 16 } = {}) => `@container ${name ? name + " " : ""}(width ${dir} ${rem(px, base)})`;

/* ---------- fluid values ---------- */

/** Everything about one fluid value: the line through (from, min) and (to, max), as clamp() with a rem
 *  term (so it zooms), what it is at any width, and whether it still reaches 200% under zoom. */
export function fluidParts(min, max, { from = RANGE.from, to = RANGE.to, unit = "vw", base = 16, precision = 4 } = {}) {
  if (!(to > from)) throw new RangeError("fluid: `to` must be wider than `from`");
  const slope = (max - min) / (to - from), intercept = min - slope * from;   // px per px, and px at width 0
  const lo = Math.min(min, max), hi = Math.max(min, max);
  const mid = slope === 0 ? rem(min, base, precision)
    : `${rem(intercept, base, precision)} ${slope < 0 ? "-" : "+"} ${num(Math.abs(slope) * 100, precision)}${unit}`;
  const css = slope === 0 ? rem(min, base, precision) : `clamp(${rem(lo, base, precision)}, ${mid}, ${rem(hi, base, precision)})`;
  return {
    min, max, from, to, unit, slope, intercept, css,
    zoomSafe: lo > 0 ? hi / lo <= ZOOM_SAFE : true,
    at: width => Math.min(hi, Math.max(lo, intercept + slope * width)),   // px at a viewport/container width
  };
}
/** clamp() from min px at `from` to max px at `to`: fluid(16, 20) → "clamp(1rem, 0.9022rem + 0.4348vw, 1.25rem)" */
export const fluid = (min, max, opts) => fluidParts(min, max, opts).css;

const STEPS = [-2, 5];
const pair = v => Array.isArray(v) ? { size: v[0], ratio: v[1] } : v;
/** A modular type scale whose base and ratio both grow with the width (16 px × 1.2 on a phone,
 *  18 px × 1.25 at 1280): every step is one clamp(). Returns { tokens, css, rows }. */
export function typeScale({ min = [16, 1.2], max = [18, 1.25], steps = STEPS, prefix = "--step", from = RANGE.from, to = RANGE.to, unit = "vw", base = 16, selector = ":root" } = {}) {
  const a = pair(min), b = pair(max), tokens = {}, rows = [];
  for (let s = steps[0]; s <= steps[1]; s++) {
    const lo = a.size * a.ratio ** s, hi = b.size * b.ratio ** s, p = fluidParts(lo, hi, { from, to, unit, base });
    tokens[`${prefix}-${s}`] = p.css;
    rows.push({ step: s, min: round(lo, 2), max: round(hi, 2), css: p.css, zoomSafe: p.zoomSafe });
  }
  return { tokens, rows, css: block(selector, tokens) };
}

export const SPACE = { "3xs": 0.25, "2xs": 0.5, xs: 0.75, s: 1, m: 1.5, l: 2, xl: 3, "2xl": 4, "3xl": 6 };
/** A space scale from one base (16 → 20 px) times fixed multipliers, each step fluid, plus "pairs"
 *  that stretch further (--space-s-l: 16 px on a phone → 40 px at 1280) for gutters and sections. */
export function spaceScale({ min = 16, max = 20, sizes = SPACE, pairs = "adjacent", prefix = "--space", from = RANGE.from, to = RANGE.to, unit = "vw", base = 16, selector = ":root" } = {}) {
  const names = Object.keys(sizes), tokens = {}, rows = [];
  const put = (name, lo, hi) => { const p = fluidParts(lo, hi, { from, to, unit, base }); tokens[`${prefix}-${name}`] = p.css; rows.push({ name, min: round(lo, 2), max: round(hi, 2), css: p.css }); };
  for (const n of names) put(n, min * sizes[n], max * sizes[n]);
  const list = pairs === "adjacent" ? names.slice(0, -1).map((n, i) => [n, names[i + 1]]) : (pairs || []);
  for (const [x, y] of list) put(`${x}-${y}`, min * sizes[x], max * sizes[y]);
  return { tokens, rows, css: block(selector, tokens) };
}
const block = (sel, tokens) => `${sel} {\n${Object.entries(tokens).map(([k, v]) => `  ${k}: ${v};`).join("\n")}\n}`;

/* ---------- content-first breakpoints ---------- */

/* the page may be zoomed or scaled around the element (a preview, a slide): rects are visual px,
   styles are layout px. k converts one into the other */
const scaleOf = el => { const w = el.offsetWidth; return w ? el.getBoundingClientRect().width / w : 1; };
const cut = n => n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).overflowX !== "visible";
/** Does the element fit its width? Nothing scrolls sideways, nothing truncates, nothing sticks out. */
export function fits(el) {
  if (el.scrollWidth > el.clientWidth + 1) return false;
  const box = el.getBoundingClientRect(), k = scaleOf(el), cs = getComputedStyle(el);
  const right = box.right - (parseFloat(cs.paddingRight) + parseFloat(cs.borderRightWidth)) * k;   // the content box: padding isn't room
  for (const n of el.querySelectorAll("*")) {
    if (n.clientWidth && cut(n)) return false;
    const r = n.getBoundingClientRect();
    if (r.width && (r.right - right) / k > .5) return false;
  }
  return true;
}
/** The narrowest width at which the element's content still fits, found by trying widths (binary
 *  search, 1 px). That number is the component's breakpoint: below it, change its shape. */
export function measure(el, { min = 160, max = 1920, name = "", base = 16, test = fits } = {}) {
  const old = el.style.cssText;
  el.style.boxSizing = "border-box"; el.style.flex = "none"; el.style.maxWidth = "none"; el.style.minWidth = "0";
  const ok = w => { el.style.width = w + "px"; return test(el); };
  let lo = min, hi = max, width = null;
  if (ok(min)) width = min;
  else if (ok(max)) {
    while (hi - lo > 1) { const m = (lo + hi) >> 1; ok(m) ? hi = m : lo = m; }
    width = hi;
  }
  el.style.cssText = old;
  if (width == null) return { width: null, rem: null, query: null };
  return { width, rem: rem(width, base), query: container(width, { name, base }) };
}

/* ---------- container sizes for JS ---------- */

/** Names a container's size from its own width, for when JS must render a different component
 *  (table vs cards in React) or the change should glide. points: { cards: 0, table: 540 } (the
 *  smallest width each name needs). Hysteresis keeps it from flapping at the boundary. */
export function adapt(el, points, { attr = "data-size", onChange, animate = false, root, hysteresis = 8, keys } = {}) {
  const list = Object.entries(points).sort((a, b) => a[1] - b[1]);
  let size = null;
  const pick = w => {
    let next = list[0][0];
    for (const [n, px] of list) if (w >= px) next = n;
    if (size && next !== size) {                                  // only switch once clearly past the line
      const cur = points[size], to = points[next];
      if (to > cur ? w < to + hysteresis : w > cur - hysteresis) return size;
    }
    return next;
  };
  const apply = w => {
    const next = pick(w);
    if (next === size) return;
    const prev = size; size = next;
    const set = () => { el.setAttribute(attr, next); onChange?.(next, prev); };
    prev && animate ? shift(root || el, set, { keys }) : set();
  };
  const ro = new ResizeObserver(([e]) => apply(e.contentBoxSize?.[0]?.inlineSize ?? e.contentRect.width));
  ro.observe(el);
  const cs = getComputedStyle(el);                              // the content box, as the observer reports it
  apply(el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
  return { get size() { return size; }, destroy: () => ro.disconnect() };
}

/* ---------- layout shifts ---------- */

const present = n => n.isConnected && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== "hidden";
const snap = (root, sel) => {
  const map = new Map();
  for (const n of root.querySelectorAll(sel)) if (present(n)) map.set(n.dataset.rsKey, { n, r: n.getBoundingClientRect() });
  return map;
};
/** Run `mutate` (a class, an attribute, a width past a breakpoint, a re-render), then glide every
 *  [data-rs-key] part from where it was to where it is now. A key can move to another element (the
 *  rail's icon becomes the tab bar's), so React can swap components. [data-rs-shift="size"] parts
 *  also scale from the old box (plain surfaces only, never text). Parts that arrive fade in. With
 *  arc: true a diagonal move curves (vertical first when it moves down, horizontal first when it
 *  moves up), so a value travelling across a reflowing card doesn't cross the text beside it;
 *  data-rs-arc="x" | "y" | "none" on a part overrides it. */
export function shift(root, mutate, { duration = T.shift, easing = EASE, keys = "[data-rs-key]", fade = true, arc = false } = {}) {
  if (reduced() || typeof root.animate !== "function") { mutate(); return []; }
  const k = scaleOf(root), before = snap(root, keys);
  mutate();
  const after = snap(root, keys), out = [];
  const delta = new Map();
  for (const [key, { n, r }] of after) {
    const was = before.get(key);
    if (!was) continue;
    const o = was.r;
    delta.set(n, [(o.left - r.left) / k, (o.top - r.top) / k, r]);
  }
  for (const [key, { n, r }] of after) {
    const d = delta.get(n);
    if (!d) {
      if (fade) out.push(n.animate([{ opacity: 0 }, { opacity: 1 }], { duration: T.fadeIn, delay: duration * 0.35, easing: OUT, fill: "backwards" }));
      continue;
    }
    let [dx, dy] = d;
    for (let p = n.parentElement; p && p !== root; p = p.parentElement) {   // a keyed ancestor already carries the move
      const pd = delta.get(p); if (pd) { dx -= pd[0]; dy -= pd[1]; break; }
    }
    const o = before.get(key).r, sized = n.dataset.rsShift === "size";
    const sx = sized && r.width ? o.width / r.width : 1, sy = sized && r.height ? o.height / r.height : 1;
    if (Math.abs(dx) < .5 && Math.abs(dy) < .5 && Math.abs(sx - 1) < .005 && Math.abs(sy - 1) < .005) continue;
    if (sized) {                                   // scale about the element's own transform-origin, so its old box lines up exactly
      const [ox = 0, oy = 0] = getComputedStyle(n).transformOrigin.split(" ").map(parseFloat);
      dx -= ox * (1 - sx); dy -= oy * (1 - sy);
    }
    const bend = n.dataset.rsArc ?? arc;                     // per part: data-rs-arc="x" | "y" | "none"
    if (bend && bend !== "none" && !sized && Math.abs(dx) > 4 && Math.abs(dy) > 4) {   // a curved path: one axis leads, so a diagonal move doesn't cut across its neighbours
      const yFirst = bend === "y" || (bend !== "x" && dy < 0);     // moving down (it came from above): drop first, then slide; moving up: slide first
      const [ex, ey] = yFirst ? [ARC.lag, ARC.lead] : [ARC.lead, ARC.lag];
      out.push(n.animate([{ transform: `translateX(${round(dx, 2)}px)` }, { transform: "none" }], { duration, easing: ex, composite: "add" }));
      out.push(n.animate([{ transform: `translateY(${round(dy, 2)}px)` }, { transform: "none" }], { duration, easing: ey, composite: "add" }));
      continue;
    }
    const from = `translate(${round(dx, 2)}px, ${round(dy, 2)}px)${sized ? ` scale(${round(sx, 4)}, ${round(sy, 4)})` : ""}`;
    out.push(n.animate([{ transform: from }, { transform: "none" }], { duration, easing, composite: "add" }));
  }
  return out;
}

/* ---------- the real viewport ---------- */

/** Keeps CSS told about the viewport a phone actually shows: --rs-vh (1% of the inner height, for
 *  browsers without dvh), --rs-vvh (the visual viewport's height), --rs-kb (how much the on-screen
 *  keyboard covers, which iOS never reports in dvh) and [data-rs-keyboard] while it's open. While the
 *  page is pinch-zoomed the gap is the zoom, not a keyboard, and --rs-kb stays 0. */
export function viewport({ root = typeof document !== "undefined" ? document.documentElement : null, threshold = 120 } = {}) {
  if (!root || typeof window === "undefined") return { destroy() {}, keyboard: () => 0 };
  const vv = window.visualViewport;
  let kb = 0, raf = 0;
  const update = () => {
    raf = 0;
    const inner = window.innerHeight, h = vv ? vv.height : inner, top = vv ? vv.offsetTop : 0;
    const vkb = navigator.virtualKeyboard?.boundingRect?.height || 0;
    const zoomed = vv && (Math.abs(vv.scale - 1) > .01 || Math.abs(vv.width - window.innerWidth) > 1);   // pinch-zoomed or shrunk to fit: the gap isn't a keyboard
    kb = Math.max(0, Math.round(Math.max(vkb, zoomed ? 0 : inner - h - top)));
    if (kb < threshold) kb = vkb > 0 ? kb : 0;                  // a toolbar sliding is not a keyboard
    root.style.setProperty("--rs-vh", `${inner / 100}px`);
    root.style.setProperty("--rs-vvh", `${Math.round(h)}px`);
    root.style.setProperty("--rs-kb", `${kb}px`);
    root.toggleAttribute("data-rs-keyboard", kb > 0);
  };
  const queue = () => { raf ||= requestAnimationFrame(update); };
  update();
  vv?.addEventListener("resize", queue); vv?.addEventListener("scroll", queue);
  window.addEventListener("resize", queue);
  navigator.virtualKeyboard?.addEventListener?.("geometrychange", queue);
  return {
    keyboard: () => kb,
    destroy() { vv?.removeEventListener("resize", queue); vv?.removeEventListener("scroll", queue); window.removeEventListener("resize", queue);
      navigator.virtualKeyboard?.removeEventListener?.("geometrychange", queue); cancelAnimationFrame(raf); },
  };
}

/** The input in hand, as attributes CSS and JS can read: data-rs-pointer ("fine" | "coarse" | "none", from the
 *  primary pointer), data-rs-hover ("hover" | "none"), data-rs-any-coarse (a touch screen exists, even
 *  on a laptop) and data-rs-input (the last pointer actually used: "mouse" | "touch" | "pen"). */
export function modality({ root = typeof document !== "undefined" ? document.documentElement : null } = {}) {
  if (!root || typeof matchMedia !== "function") return { destroy() {} };
  const qs = { fine: matchMedia("(pointer: fine)"), coarse: matchMedia("(pointer: coarse)"), hover: matchMedia("(hover: hover)"), any: matchMedia("(any-pointer: coarse)") };
  const sync = () => {
    root.setAttribute("data-rs-pointer", qs.fine.matches ? "fine" : qs.coarse.matches ? "coarse" : "none");
    root.setAttribute("data-rs-hover", qs.hover.matches ? "hover" : "none");
    root.toggleAttribute("data-rs-any-coarse", qs.any.matches);
  };
  const used = e => root.setAttribute("data-rs-input", e.pointerType || "mouse");
  sync();
  Object.values(qs).forEach(q => q.addEventListener("change", sync));
  addEventListener("pointerdown", used, { capture: true, passive: true });
  return { destroy() { Object.values(qs).forEach(q => q.removeEventListener("change", sync)); removeEventListener("pointerdown", used, { capture: true }); } };
}

/* ---------- command line ---------- */

const cli = typeof process !== "undefined" && process.argv?.[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (cli) {
  const [cmd, ...rest] = process.argv.slice(2), o = {}, pos = [];
  for (let i = 0; i < rest.length; i++) rest[i].startsWith("--") ? o[rest[i].slice(2)] = rest[++i] : pos.push(rest[i]);
  const range = { from: +(o.from ?? RANGE.from), to: +(o.to ?? RANGE.to), unit: o.unit ?? "vw" };
  const ratio = s => s.split(":").map(Number);
  const steps = (o.steps ?? "-2..5").split("..").map(Number);
  if (cmd === "fluid" && pos.length >= 2) {
    const p = fluidParts(+pos[0], +pos[1], range);
    console.log(p.css);
    console.log(`/* ${pos[0]}px at ${range.from}px → ${pos[1]}px at ${range.to}px${p.zoomSafe ? "" : ` · max is over ${ZOOM_SAFE}× min: zoom can't reach 200%`} */`);
  } else if (cmd === "type") {
    const s = typeScale({ min: ratio(pos[0] ?? "16:1.2"), max: ratio(pos[1] ?? "18:1.25"), steps, ...range });
    console.log(s.css);
    console.log(s.rows.map(r => `/* step ${String(r.step).padStart(2)}  ${String(r.min).padStart(6)} → ${String(r.max).padEnd(6)} px${r.zoomSafe ? "" : "  (not zoom safe)"} */`).join("\n"));
  } else if (cmd === "space") {
    console.log(spaceScale({ min: +(pos[0] ?? 16), max: +(pos[1] ?? 20), ...range }).css);
  } else {
    console.log("usage:\n  node responsive-strategy.js fluid <min px> <max px> [--from 360 --to 1280 --unit vw|cqi]\n  node responsive-strategy.js type <size:ratio at from> <size:ratio at to> [--steps -2..5]\n  node responsive-strategy.js space <base at from> <base at to>");
    process.exitCode = cmd ? 1 : 0;
  }
}
