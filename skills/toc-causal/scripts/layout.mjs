const NODE_W = 260;
const NODE_H = 90;
const HUB_W = 46;
const HUB_H = 26;
const DUMMY_W = 36;
const DUMMY_H = 10;
const GAP_X = 44;
const NODE_GAP_Y = 166;
const HUB_GAP_Y = 82;

function cross2(ax, ay, bx, by) {
  return ax * by - ay * bx;
}

function segmentsIntersect(p1, p2, p3, p4) {
  const [x1, y1] = p1, [x2, y2] = p2, [x3, y3] = p3, [x4, y4] = p4;
  if (
    Math.max(x1, x2) <= Math.min(x3, x4) + 1e-6 ||
    Math.max(x3, x4) <= Math.min(x1, x2) + 1e-6 ||
    Math.max(y1, y2) <= Math.min(y3, y4) + 1e-6 ||
    Math.max(y3, y4) <= Math.min(y1, y2) + 1e-6
  ) return false;
  const d1 = cross2(x4 - x3, y4 - y3, x1 - x3, y1 - y3);
  const d2 = cross2(x4 - x3, y4 - y3, x2 - x3, y2 - y3);
  const d3 = cross2(x2 - x1, y2 - y1, x3 - x1, y3 - y1);
  const d4 = cross2(x2 - x1, y2 - y1, x4 - x1, y4 - y1);
  return ((d1 > 1e-6 && d2 < -1e-6) || (d1 < -1e-6 && d2 > 1e-6)) &&
         ((d3 > 1e-6 && d4 < -1e-6) || (d3 < -1e-6 && d4 > 1e-6));
}

function sampleCubicBezier(p0, c1, c2, p3, steps = 14) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const x = mt * mt * mt * p0[0] + 3 * mt * mt * t * c1[0] + 3 * mt * t * t * c2[0] + t * t * t * p3[0];
    const y = mt * mt * mt * p0[1] + 3 * mt * mt * t * c1[1] + 3 * mt * t * t * c2[1] + t * t * t * p3[1];
    pts.push([x, y]);
  }
  return pts;
}

export function sampleSmoothCurve(pts, stepsPerSeg = 14) {
  if (!pts || pts.length < 2) return pts || [];
  if (pts.length === 2) {
    const [x1, y1] = pts[0], [x2, y2] = pts[1];
    const dx = x2 - x1, dy = y2 - y1;
    return sampleCubicBezier(
      pts[0],
      [x1 + dx * 0.14, y1 + dy * 0.38],
      [x2 - dx * 0.14, y2 - dy * 0.38],
      pts[1],
      stepsPerSeg
    );
  }
  const out = [];
  const n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(n - 1, i + 2)];
    const d12 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const minY = Math.min(p1[1], p2[1]);
    const maxY = Math.max(p1[1], p2[1]);
    const clampY = (y) => Math.max(minY, Math.min(maxY, y));
    let c1;
    if (i === 0) {
      c1 = [p1[0], (p1[1] + p2[1]) / 2];
    } else {
      const d01 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      const tx = p2[0] - p0[0], ty = p2[1] - p0[1];
      const tl = Math.hypot(tx, ty) || 1;
      const mag = Math.min(d12, d01) * 0.35;
      c1 = [p1[0] + (tx / tl) * mag, clampY(p1[1] + (ty / tl) * mag)];
    }
    let c2;
    if (i === n - 2) {
      c2 = [p2[0], (p1[1] + p2[1]) / 2];
    } else {
      const d23 = Math.hypot(p3[0] - p2[0], p3[1] - p2[1]);
      const tx = p3[0] - p1[0], ty = p3[1] - p1[1];
      const tl = Math.hypot(tx, ty) || 1;
      const mag = Math.min(d12, d23) * 0.35;
      c2 = [p2[0] - (tx / tl) * mag, clampY(p2[1] - (ty / tl) * mag)];
    }
    const seg = sampleCubicBezier(p1, c1, c2, p2, stepsPerSeg);
    if (i > 0) seg.shift();
    out.push(...seg);
  }
  return out;
}

function curveClearsNodes(pts, ignoreIds, nodeRects, margin = 8) {
  const sampled = sampleSmoothCurve(pts, 16);
  for (let i = 1; i < sampled.length - 1; i++) {
    const [x, y] = sampled[i];
    for (const r of nodeRects) {
      if (ignoreIds.has(r.id)) continue;
      if (x > r.x1 - margin && x < r.x2 + margin && y > r.y1 - margin && y < r.y2 + margin) {
        return false;
      }
    }
  }
  return true;
}

function simplifyWaypoints(rawPts, ignoreIds, nodeRects) {
  if (rawPts.length <= 2) return rawPts;
  const p0 = rawPts[0];
  const pEnd = rawPts[rawPts.length - 1];

  // Preserve topological side of every intermediate node relative to Sugiyama's crossing-free dummy lane
  const preservesTopology = (candPts) => {
    const sampled = sampleSmoothCurve(candPts, 16);
    for (let k = 1; k < rawPts.length - 1; k++) {
      const [dx, dy] = rawPts[k];
      let bestPt = sampled[0], bestDist = Infinity;
      for (const sp of sampled) {
        const d = Math.abs(sp[1] - dy);
        if (d < bestDist) { bestDist = d; bestPt = sp; }
      }
      for (const r of nodeRects) {
        if (ignoreIds.has(r.id)) continue;
        if (dy < r.y1 - 10 || dy > r.y2 + 10) continue;
        const cx = (r.x1 + r.x2) / 2;
        if ((dx < cx && bestPt[0] > cx) || (dx > cx && bestPt[0] < cx)) return false;
      }
    }
    return true;
  };

  // Priority 1: Direct 0-bend taut curve if completely clear and crossing-free
  if (curveClearsNodes([p0, pEnd], ignoreIds, nodeRects, 8) && preservesTopology([p0, pEnd])) {
    return [p0, pEnd];
  }

  // Priority 2: Minimum-detour corridor on the SAME topological side as Sugiyama's dummy lane
  const topY = Math.min(p0[1], pEnd[1]);
  const botY = Math.max(p0[1], pEnd[1]);
  const midY = Math.round((p0[1] + pEnd[1]) / 2);
  const midX = Math.round((p0[0] + pEnd[0]) / 2);
  const between = nodeRects.filter((r) => !ignoreIds.has(r.id) && r.y2 > topY + 6 && r.y1 < botY - 6);
  const candXs = new Set([midX, ...rawPts.slice(1, -1).map((p) => Math.round(p[0]))]);
  const byRow = new Map();
  for (const r of between) {
    const key = Math.round((r.y1 + r.y2) / 2);
    if (!byRow.has(key)) byRow.set(key, []);
    byRow.get(key).push(r);
  }
  for (const row of byRow.values()) {
    row.sort((a, b) => a.x1 - b.x1);
    candXs.add(Math.round(row[0].x1 - 24));
    candXs.add(Math.round(row[row.length - 1].x2 + 24));
    for (let k = 0; k + 1 < row.length; k++) {
      candXs.add(Math.round((row[k].x2 + row[k + 1].x1) / 2));
    }
  }
  const sortedXs = [...candXs].sort((a, b) => Math.abs(a - midX) - Math.abs(b - midX));
  const yBelow = between.length ? Math.round(Math.max(...between.map((r) => r.y2)) + 12) : midY + 48;
  const yAbove = between.length ? Math.round(Math.min(...between.map((r) => r.y1)) - 12) : midY - 48;
  for (const cx of sortedXs) {
    const onePt = [p0, [cx, midY], pEnd];
    if (curveClearsNodes(onePt, ignoreIds, nodeRects, 6) && preservesTopology(onePt)) return onePt;
    if (yBelow < botY - 8 && yAbove > topY + 8) {
      const twoPt = [p0, [cx, yBelow], [cx, yAbove], pEnd];
      if (curveClearsNodes(twoPt, ignoreIds, nodeRects, 5) && preservesTopology(twoPt)) return twoPt;
    }
  }

  // Priority 3: Greedy String Pulling on Sugiyama dummy waypoints
  const kept = [p0];
  let cur = 0;
  while (cur < rawPts.length - 1) {
    let next = rawPts.length - 1;
    while (next > cur + 1) {
      if (curveClearsNodes([rawPts[cur], rawPts[next]], ignoreIds, nodeRects, 8)) break;
      next--;
    }
    kept.push(rawPts[next]);
    cur = next;
  }
  if (kept.length === 3 && !curveClearsNodes(kept, ignoreIds, nodeRects, 6)) {
    const [a, m, b] = kept;
    const yb = m[1] + NODE_H / 2 + 10;
    const ya = m[1] - NODE_H / 2 - 14;
    for (const shift of [-20, 0, 20, -40, 40]) {
      const wrap = [a, [m[0] + shift, yb], [m[0] + shift, ya], b];
      if (curveClearsNodes(wrap, ignoreIds, nodeRects, 4)) return wrap;
    }
  }
  return kept;
}

function countPairCrossings(upper, lower, adjDown) {
  const posLower = new Map(lower.map((id, i) => [id, i]));
  const edges = [];
  for (let i = 0; i < upper.length; i++) {
    for (const v of adjDown.get(upper[i]) || []) {
      const j = posLower.get(v);
      if (j !== undefined) edges.push([i, j]);
    }
  }
  let c = 0;
  for (let a = 0; a < edges.length; a++) {
    for (let b = a + 1; b < edges.length; b++) {
      const [u1, v1] = edges[a];
      const [u2, v2] = edges[b];
      if ((u1 < u2 && v1 > v2) || (u1 > u2 && v1 < v2)) c++;
    }
  }
  return c;
}

function totalCrossings(layerLists, adjDown) {
  let sum = 0;
  for (let l = layerLists.length - 1; l >= 1; l--) {
    sum += countPairCrossings(layerLists[l], layerLists[l - 1], adjDown);
  }
  return sum;
}

function computeSpanCost(layers, vMeta, adjDown) {
  const xMap = new Map();
  for (const arr of layers) {
    const totalW = arr.reduce((s, id) => s + vMeta.get(id).w, 0) + Math.max(0, arr.length - 1) * GAP_X;
    let x = -totalW / 2;
    for (const id of arr) {
      const w = vMeta.get(id).w;
      xMap.set(id, x + w / 2);
      x += w + GAP_X;
    }
  }
  let cost = 0;
  for (let l = 1; l < layers.length; l++) {
    for (const u of layers[l]) {
      const uDummy = vMeta.get(u).type === 'dummy';
      for (const v of adjDown.get(u) || []) {
        const w = uDummy || vMeta.get(v).type === 'dummy' ? 2.5 : 1.0;
        cost += w * Math.abs(xMap.get(u) - xMap.get(v));
      }
    }
  }
  return cost;
}

function computeFanIntrusion(layers, vMeta, adjUp, adjDown) {
  let intrusion = 0;
  const checkSide = (srcLayer, dstLayer, adj) => {
    const posDst = new Map(dstLayer.map((id, i) => [id, i]));
    for (const u of srcLayer) {
      const ns = (adj.get(u) || []).map((v) => posDst.get(v)).filter((i) => i !== undefined);
      if (ns.length < 2) continue;
      const nsSet = new Set(ns);
      const lo = Math.min(...ns), hi = Math.max(...ns);
      for (let k = lo + 1; k < hi; k++) {
        if (!nsSet.has(k)) intrusion += vMeta.get(dstLayer[k]).w;
      }
    }
  };
  for (let l = 0; l < layers.length; l++) {
    if (l + 1 < layers.length) checkSide(layers[l], layers[l + 1], adjUp);
    if (l - 1 >= 0) checkSide(layers[l], layers[l - 1], adjDown);
  }
  return intrusion;
}

function isBetterOrder(cA, intrA, spanA, cB, intrB, spanB) {
  if (cA !== cB) return cA < cB;
  if (intrA !== intrB) return intrA < intrB;
  return spanA < spanB - 1;
}

function optimizeOrdering(initialLayers, adjUp, adjDown, vMeta) {
  const layers = initialLayers.map((arr) => [...arr]);
  const sweep = (l, neighborLayer, adj) => {
    const nPos = new Map(neighborLayer.map((id, i) => [id, i]));
    const scored = layers[l].map((id, idx) => {
      const ns = (adj.get(id) || []).map((x) => nPos.get(x)).filter((v) => v !== undefined);
      const bc = ns.length ? ns.reduce((s, v) => s + v, 0) / ns.length : idx;
      return { id, bc, idx };
    });
    scored.sort((a, b) => (Math.abs(a.bc - b.bc) > 1e-6 ? a.bc - b.bc : a.idx - b.idx));
    layers[l] = scored.map((s) => s.id);
  };

  const transpose = () => {
    let improved = true;
    let guard = 0;
    while (improved && guard++ < 16) {
      improved = false;
      for (let l = 0; l < layers.length; l++) {
        for (let i = 0; i + 1 < layers[l].length; i++) {
          const before =
            (l + 1 < layers.length ? countPairCrossings(layers[l + 1], layers[l], adjDown) : 0) +
            (l - 1 >= 0 ? countPairCrossings(layers[l], layers[l - 1], adjDown) : 0);
          const intrBefore = computeFanIntrusion(layers, vMeta, adjUp, adjDown);
          const spanBefore = computeSpanCost(layers, vMeta, adjDown);
          [layers[l][i], layers[l][i + 1]] = [layers[l][i + 1], layers[l][i]];
          const after =
            (l + 1 < layers.length ? countPairCrossings(layers[l + 1], layers[l], adjDown) : 0) +
            (l - 1 >= 0 ? countPairCrossings(layers[l], layers[l - 1], adjDown) : 0);
          const intrAfter = after === before ? computeFanIntrusion(layers, vMeta, adjUp, adjDown) : Infinity;
          const spanAfter = after === before && intrAfter === intrBefore ? computeSpanCost(layers, vMeta, adjDown) : Infinity;
          if (isBetterOrder(after, intrAfter, spanAfter, before, intrBefore, spanBefore)) {
            improved = true;
          } else {
            [layers[l][i], layers[l][i + 1]] = [layers[l][i + 1], layers[l][i]];
          }
        }
      }
    }
  };

  let best = layers.map((arr) => [...arr]);
  let bestC = totalCrossings(layers, adjDown);
  let bestIntr = computeFanIntrusion(layers, vMeta, adjUp, adjDown);
  let bestSpan = computeSpanCost(layers, vMeta, adjDown);

  for (let iter = 0; iter < 10; iter++) {
    for (let l = 1; l < layers.length; l++) sweep(l, layers[l - 1], adjDown);
    for (let l = layers.length - 2; l >= 0; l--) sweep(l, layers[l + 1], adjUp);
    transpose();
    const c = totalCrossings(layers, adjDown);
    const intr = computeFanIntrusion(layers, vMeta, adjUp, adjDown);
    const sp = computeSpanCost(layers, vMeta, adjDown);
    if (isBetterOrder(c, intr, sp, bestC, bestIntr, bestSpan)) {
      bestC = c;
      bestIntr = intr;
      bestSpan = sp;
      best = layers.map((arr) => [...arr]);
    }
  }
  return { layers: best, crossings: bestC, intrusion: bestIntr, span: bestSpan };
}

export function computeSugiyamaLayout(projected) {
  const realNodes = projected.nodes || [];
  const realEdges = projected.edges || [];
  if (realNodes.length === 0) {
    return {
      nodeW: NODE_W, nodeH: NODE_H,
      nodes: {}, hubs: {}, routes: {},
      bounds: { minX: 0, minY: 0, maxX: 800, maxY: 500 }
    };
  }

  const vMeta = new Map();
  const rawEdges = [];

  for (const n of realNodes) {
    vMeta.set(n.id, { id: n.id, type: 'node', w: NODE_W, h: NODE_H, kind: n.kind });
  }
  for (const e of realEdges) {
    if (!vMeta.has(e.to)) continue;
    const sources = e.from.filter((f) => vMeta.has(f));
    if (!sources.length) continue;
    if (e.gate === 'and' && sources.length >= 2) {
      const hid = `hub:${e.id}`;
      vMeta.set(hid, { id: hid, type: 'hub', w: HUB_W, h: HUB_H, edgeId: e.id });
      for (const s of sources) rawEdges.push({ from: s, to: hid, edgeId: e.id, leg: 'in', srcId: s });
      rawEdges.push({ from: hid, to: e.to, edgeId: e.id, leg: 'out', srcId: hid });
    } else {
      for (const s of sources) rawEdges.push({ from: s, to: e.to, edgeId: e.id, leg: 'single', srcId: s });
    }
  }

  // Stage 1: Longest-path layering + Pull-Up minimum-span tightening
  const layer = new Map([...vMeta.keys()].map((id) => [id, 0]));
  for (let pass = 0; pass < vMeta.size + 2; pass++) {
    let changed = false;
    for (const re of rawEdges) {
      const cand = layer.get(re.from) + 1;
      if (cand > layer.get(re.to)) {
        layer.set(re.to, cand);
        changed = true;
      }
    }
    if (!changed) break;
  }

  const preds = new Map([...vMeta.keys()].map((id) => [id, []]));
  const succs = new Map([...vMeta.keys()].map((id) => [id, []]));
  for (const re of rawEdges) {
    preds.get(re.to).push(re.from);
    succs.get(re.from).push(re.to);
  }

  // Pull up non-core_problem roots & hubs to sit right beneath their nearest target (eliminates long jumps)
  for (let pass = 0; pass < 4; pass++) {
    for (const [id, meta] of vMeta.entries()) {
      const out = succs.get(id);
      if (!out.length) continue;
      if (meta.type === 'node' && meta.kind === 'core_problem') continue;
      const minSucc = Math.min(...out.map((v) => layer.get(v)));
      const maxPred = preds.get(id).length ? Math.max(...preds.get(id).map((u) => layer.get(u))) : -1;
      const targetLayer = minSucc - 1;
      if (targetLayer > layer.get(id) && targetLayer > maxPred) {
        layer.set(id, targetLayer);
      }
    }
  }

  // Stage 1b: Insert Dummy Vertices for edges spanning > 1 layer
  const properEdges = [];
  const edgeChains = new Map();
  let dummySeq = 0;

  for (let idx = 0; idx < rawEdges.length; idx++) {
    const re = rawEdges[idx];
    const lFrom = layer.get(re.from);
    const lTo = layer.get(re.to);
    const chain = [re.from];
    let prev = re.from;
    for (let l = lFrom + 1; l < lTo; l++) {
      const did = `dum:${idx}:${l}:${dummySeq++}`;
      vMeta.set(did, { id: did, type: 'dummy', w: DUMMY_W, h: DUMMY_H });
      layer.set(did, l);
      properEdges.push({ from: prev, to: did });
      chain.push(did);
      prev = did;
    }
    properEdges.push({ from: prev, to: re.to });
    chain.push(re.to);
    edgeChains.set(idx, { ...re, chain });
  }

  const maxL = Math.max(0, ...layer.values());
  const baseLayers = Array.from({ length: maxL + 1 }, () => []);
  for (const [id, l] of layer.entries()) baseLayers[l].push(id);

  const adjUp = new Map([...vMeta.keys()].map((id) => [id, []]));
  const adjDown = new Map([...vMeta.keys()].map((id) => [id, []]));
  for (const pe of properEdges) {
    adjUp.get(pe.from).push(pe.to);
    adjDown.get(pe.to).push(pe.from);
  }

  // Stage 2: Crossing minimization + fan contiguity + pixel-span tie-breaking (2 seeds)
  const run1 = optimizeOrdering(baseLayers, adjUp, adjDown, vMeta);
  const revLayers = baseLayers.map((arr) => [...arr].reverse());
  const run2 = optimizeOrdering(revLayers, adjUp, adjDown, vMeta);
  const orderedLayers = isBetterOrder(
    run2.crossings, run2.intrusion, run2.span,
    run1.crossings, run1.intrusion, run1.span
  )
    ? run2.layers
    : run1.layers;

  // Stage 3: Pyramid-balanced coordinate assignment
  const yByLayer = new Array(maxL + 1).fill(0);
  let curY = 84;
  for (let l = maxL; l >= 0; l--) {
    yByLayer[l] = curY;
    if (l > 0) {
      const isPureVirtual = (arr) => arr.every((id) => vMeta.get(id).type !== 'node');
      const gap = isPureVirtual(orderedLayers[l]) || isPureVirtual(orderedLayers[l - 1]) ? HUB_GAP_Y : NODE_GAP_Y;
      curY += gap;
    }
  }

  const posX = new Map();
  const packLayerCentered = (arr) => {
    const totalW = arr.reduce((s, id) => s + vMeta.get(id).w, 0) + Math.max(0, arr.length - 1) * GAP_X;
    let x = -totalW / 2;
    for (const id of arr) {
      const w = vMeta.get(id).w;
      posX.set(id, x + w / 2);
      x += w + GAP_X;
    }
  };
  for (let l = 0; l <= maxL; l++) packLayerCentered(orderedLayers[l]);

  const enforceSpacing = (arr) => {
    if (!arr.length) return;
    const targetMean = arr.reduce((s, id) => s + posX.get(id), 0) / arr.length;
    for (let i = 1; i < arr.length; i++) {
      const prev = arr[i - 1], cur = arr[i];
      const minD = (vMeta.get(prev).w + vMeta.get(cur).w) / 2 + GAP_X;
      if (posX.get(cur) - posX.get(prev) < minD) {
        posX.set(cur, posX.get(prev) + minD);
      }
    }
    const curMean = arr.reduce((s, id) => s + posX.get(id), 0) / arr.length;
    const shift = curMean - targetMean;
    for (const id of arr) posX.set(id, posX.get(id) - shift);
  };

  for (let iter = 0; iter < 12; iter++) {
    for (let l = maxL - 1; l >= 0; l--) {
      for (const id of orderedLayers[l]) {
        const up = adjUp.get(id);
        if (up.length) {
          const avg = up.reduce((s, v) => s + posX.get(v), 0) / up.length;
          posX.set(id, posX.get(id) * 0.25 + avg * 0.75);
        }
      }
      enforceSpacing(orderedLayers[l]);
    }
    for (let l = 1; l <= maxL; l++) {
      for (const id of orderedLayers[l]) {
        const dn = adjDown.get(id);
        if (dn.length) {
          const avg = dn.reduce((s, u) => s + posX.get(u), 0) / dn.length;
          posX.set(id, posX.get(id) * 0.25 + avg * 0.75);
        }
      }
      enforceSpacing(orderedLayers[l]);
    }
  }

  // Shift into positive coordinate space
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [id, meta] of vMeta.entries()) {
    const x = posX.get(id);
    const y = yByLayer[layer.get(id)];
    minX = Math.min(minX, x - meta.w / 2);
    maxX = Math.max(maxX, x + meta.w / 2);
    minY = Math.min(minY, y - meta.h / 2);
    maxY = Math.max(maxY, y + meta.h / 2);
  }
  const offsetX = Math.round(64 - minX);
  const pos = new Map();
  for (const [id] of vMeta.entries()) {
    pos.set(id, [Math.round(posX.get(id) + offsetX), Math.round(yByLayer[layer.get(id)])]);
  }

  // Stage 4: Port ordering & waypoint routing
  const outSlots = new Map();
  const inSlots = new Map();
  for (const [idx, ch] of edgeChains.entries()) {
    const first = ch.chain[0];
    const nextAfterFirst = ch.chain[1];
    const last = ch.chain[ch.chain.length - 1];
    const prevBeforeLast = ch.chain[ch.chain.length - 2];
    if (vMeta.get(first).type === 'node') {
      if (!outSlots.has(first)) outSlots.set(first, []);
      outSlots.get(first).push({ idx, peerX: pos.get(nextAfterFirst)[0] });
    }
    if (vMeta.get(last).type === 'node') {
      if (!inSlots.has(last)) inSlots.set(last, []);
      inSlots.get(last).push({ idx, peerX: pos.get(prevBeforeLast)[0] });
    }
  }

  const outPortX = new Map();
  for (const [nid, list] of outSlots.entries()) {
    list.sort((a, b) => a.peerX - b.peerX);
    const [cx] = pos.get(nid);
    const span = Math.min(NODE_W * 0.34, Math.max(0, (list.length - 1) * 28));
    list.forEach((item, i) => {
      const px = list.length === 1 ? cx : Math.round(cx - span + (2 * span * i) / (list.length - 1));
      outPortX.set(item.idx, px);
    });
  }

  const inPortX = new Map();
  for (const [nid, list] of inSlots.entries()) {
    list.sort((a, b) => a.peerX - b.peerX);
    const [cx] = pos.get(nid);
    const span = Math.min(NODE_W * 0.34, Math.max(0, (list.length - 1) * 28));
    list.forEach((item, i) => {
      const px = list.length === 1 ? cx : Math.round(cx - span + (2 * span * i) / (list.length - 1));
      inPortX.set(item.idx, px);
    });
  }

  const nodesOut = {};
  const hubsOut = {};
  for (const [id, meta] of vMeta.entries()) {
    const [x, y] = pos.get(id);
    if (meta.type === 'node') nodesOut[id] = { x, y, layer: layer.get(id) };
    else if (meta.type === 'hub') hubsOut[meta.edgeId] = { x, y, layer: layer.get(id) };
  }

  // Stage 4: Direct Line-of-Sight Cubic Bezier + String-Pulled Smooth Spline routing
  const nodeRects = Object.entries(nodesOut).map(([id, n]) => ({
    id,
    x1: n.x - NODE_W / 2,
    y1: n.y - NODE_H / 2,
    x2: n.x + NODE_W / 2,
    y2: n.y + NODE_H / 2
  }));

  const routesOut = {};
  for (const [idx, ch] of edgeChains.entries()) {
    const rawPts = ch.chain.map((vid, k) => {
      const [vx, vy] = pos.get(vid);
      const m = vMeta.get(vid);
      if (k === 0) {
        const px = outPortX.has(idx) ? outPortX.get(idx) : vx;
        return [px, vy - m.h / 2];
      }
      if (k === ch.chain.length - 1) {
        const px = inPortX.has(idx) ? inPortX.get(idx) : vx;
        return [px, vy + m.h / 2 + (m.type === 'node' ? 3 : 0)];
      }
      return [vx, vy];
    });
    const ignoreIds = new Set([ch.chain[0], ch.chain[ch.chain.length - 1]]);
    const pts = simplifyWaypoints(rawPts, ignoreIds, nodeRects);
    if (!routesOut[ch.edgeId]) routesOut[ch.edgeId] = { inLegs: [], outLeg: null };
    if (ch.leg === 'out') routesOut[ch.edgeId].outLeg = pts;
    else routesOut[ch.edgeId].inLegs.push({ from: ch.srcId, points: pts });
  }

  return {
    nodeW: NODE_W,
    nodeH: NODE_H,
    nodes: nodesOut,
    hubs: hubsOut,
    routes: routesOut,
    bounds: {
      minX: Math.round(minX + offsetX - 48),
      minY: Math.round(minY - 54),
      maxX: Math.round(maxX + offsetX + 48),
      maxY: Math.round(maxY + 48)
    }
  };
}

export function measureLayoutQuality(layout) {
  const nodeEntries = Object.entries(layout.nodes);
  const { nodeW, nodeH } = layout;

  let nodeOverlaps = 0;
  for (let i = 0; i < nodeEntries.length; i++) {
    for (let j = i + 1; j < nodeEntries.length; j++) {
      const [, a] = nodeEntries[i];
      const [, b] = nodeEntries[j];
      if (Math.abs(a.x - b.x) < nodeW + 10 && Math.abs(a.y - b.y) < nodeH + 10) nodeOverlaps++;
    }
  }

  const curves = [];
  for (const [edgeId, r] of Object.entries(layout.routes)) {
    for (const leg of r.inLegs) {
      curves.push({ owner: `${edgeId}:in:${leg.from}`, sampled: sampleSmoothCurve(leg.points, 14) });
    }
    if (r.outLeg) {
      curves.push({ owner: `${edgeId}:out`, sampled: sampleSmoothCurve(r.outLeg, 14) });
    }
  }

  let edgeCrossings = 0;
  for (let i = 0; i < curves.length; i++) {
    for (let j = i + 1; j < curves.length; j++) {
      const a = curves[i].sampled, b = curves[j].sampled;
      let crossed = false;
      for (let p = 0; p + 1 < a.length && !crossed; p++) {
        for (let q = 0; q + 1 < b.length && !crossed; q++) {
          if (segmentsIntersect(a[p], a[p + 1], b[q], b[q + 1])) crossed = true;
        }
      }
      if (crossed) edgeCrossings++;
    }
  }

  let nodePenetrations = 0;
  for (const c of curves) {
    const s = c.sampled;
    for (const [, n] of nodeEntries) {
      const x1 = n.x - nodeW / 2 + 2, x2 = n.x + nodeW / 2 - 2;
      const y1 = n.y - nodeH / 2 + 2, y2 = n.y + nodeH / 2 - 2;
      let hit = false;
      for (let k = 1; k < s.length - 1; k++) {
        const [x, y] = s[k];
        if (x > x1 && x < x2 && y > y1 && y < y2) { hit = true; break; }
      }
      if (hit) nodePenetrations++;
    }
  }

  return { nodeOverlaps, edgeCrossings, nodePenetrations };
}
