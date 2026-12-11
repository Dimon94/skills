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

function segmentIntersectsRect(p1, p2, rx, ry, rw, rh) {
  const [x1, y1] = p1, [x2, y2] = p2;
  const xMin = rx + 2, xMax = rx + rw - 2, yMin = ry + 2, yMax = ry + rh - 2;
  if (Math.max(x1, x2) < xMin || Math.min(x1, x2) > xMax || Math.max(y1, y2) < yMin || Math.min(y1, y2) > yMax) {
    return false;
  }
  const inside = (x, y) => x > xMin && x < xMax && y > yMin && y < yMax;
  if (inside(x1, y1) || inside(x2, y2)) return true;
  const corners = [[xMin, yMin], [xMax, yMin], [xMax, yMax], [xMin, yMax]];
  for (let i = 0; i < 4; i++) {
    if (segmentsIntersect(p1, p2, corners[i], corners[(i + 1) % 4])) return true;
  }
  return false;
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

function optimizeOrdering(initialLayers, adjUp, adjDown) {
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
    while (improved && guard++ < 12) {
      improved = false;
      for (let l = 0; l < layers.length; l++) {
        for (let i = 0; i + 1 < layers[l].length; i++) {
          const before =
            (l + 1 < layers.length ? countPairCrossings(layers[l + 1], layers[l], adjDown) : 0) +
            (l - 1 >= 0 ? countPairCrossings(layers[l], layers[l - 1], adjDown) : 0);
          [layers[l][i], layers[l][i + 1]] = [layers[l][i + 1], layers[l][i]];
          const after =
            (l + 1 < layers.length ? countPairCrossings(layers[l + 1], layers[l], adjDown) : 0) +
            (l - 1 >= 0 ? countPairCrossings(layers[l], layers[l - 1], adjDown) : 0);
          if (after < before) {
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

  for (let iter = 0; iter < 10; iter++) {
    for (let l = 1; l < layers.length; l++) sweep(l, layers[l - 1], adjDown);
    for (let l = layers.length - 2; l >= 0; l--) sweep(l, layers[l + 1], adjUp);
    transpose();
    const c = totalCrossings(layers, adjDown);
    if (c < bestC) {
      bestC = c;
      best = layers.map((arr) => [...arr]);
      if (bestC === 0) break;
    }
  }
  return { layers: best, crossings: bestC };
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

  // Stage 2: Crossing minimization (2 seeds: original + reversed, pick global min crossings)
  const run1 = optimizeOrdering(baseLayers, adjUp, adjDown);
  const revLayers = baseLayers.map((arr) => [...arr].reverse());
  const run2 = optimizeOrdering(revLayers, adjUp, adjDown);
  const orderedLayers = run2.crossings < run1.crossings ? run2.layers : run1.layers;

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
    for (let i = 1; i < arr.length; i++) {
      const prev = arr[i - 1], cur = arr[i];
      const minD = (vMeta.get(prev).w + vMeta.get(cur).w) / 2 + GAP_X;
      if (posX.get(cur) - posX.get(prev) < minD) {
        posX.set(cur, posX.get(prev) + minD);
      }
    }
    const minEdge = posX.get(arr[0]) - vMeta.get(arr[0]).w / 2;
    const maxEdge = posX.get(arr[arr.length - 1]) + vMeta.get(arr[arr.length - 1]).w / 2;
    const shift = (minEdge + maxEdge) / 2;
    for (const id of arr) posX.set(id, posX.get(id) - shift);
  };

  for (let iter = 0; iter < 6; iter++) {
    for (let l = maxL - 1; l >= 0; l--) {
      for (const id of orderedLayers[l]) {
        const up = adjUp.get(id);
        if (up.length) {
          const avg = up.reduce((s, v) => s + posX.get(v), 0) / up.length;
          posX.set(id, posX.get(id) * 0.35 + avg * 0.65);
        }
      }
      enforceSpacing(orderedLayers[l]);
    }
    for (let l = 1; l <= maxL; l++) {
      for (const id of orderedLayers[l]) {
        const dn = adjDown.get(id);
        if (dn.length) {
          const avg = dn.reduce((s, u) => s + posX.get(u), 0) / dn.length;
          posX.set(id, posX.get(id) * 0.35 + avg * 0.65);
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

  // Assign staggered horizontal tracks per corridor to prevent channel crossings
  const corridorHops = new Map();
  const hopList = [];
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
    const hops = [];
    for (let k = 0; k + 1 < rawPts.length; k++) {
      const a = rawPts[k], b = rawPts[k + 1];
      const lFrom = layer.get(ch.chain[k]);
      const uMeta = vMeta.get(ch.chain[k]);
      const vMetaNext = vMeta.get(ch.chain[k + 1]);
      const yBot = pos.get(ch.chain[k])[1] - uMeta.h / 2;
      const yTop = pos.get(ch.chain[k + 1])[1] + vMetaNext.h / 2;
      const baseMidY = Math.round((yBot + yTop) / 2);
      const hop = { idx, k, a, b, lFrom, baseMidY, midY: baseMidY, needsBend: Math.abs(a[0] - b[0]) > 40 };
      hops.push(hop);
      if (hop.needsBend) {
        if (!corridorHops.has(lFrom)) corridorHops.set(lFrom, []);
        corridorHops.get(lFrom).push(hop);
      }
    }
    hopList.push({ ch, rawPts, hops });
  }

  for (const [lFrom, list] of corridorHops.entries()) {
    const maxHFrom = Math.max(...orderedLayers[lFrom].map((id) => vMeta.get(id).h));
    const maxHTo = Math.max(...orderedLayers[lFrom + 1].map((id) => vMeta.get(id).h));
    const sharedMidY = Math.round(((yByLayer[lFrom] - maxHFrom / 2) + (yByLayer[lFrom + 1] + maxHTo / 2)) / 2);
    list.sort((h1, h2) => {
      const dir1 = h1.b[0] > h1.a[0] ? 1 : -1;
      const dir2 = h2.b[0] > h2.a[0] ? 1 : -1;
      if (dir1 !== dir2) return dir1 - dir2;
      return dir1 > 0 ? h2.a[0] - h1.a[0] : h1.a[0] - h2.a[0];
    });
    const step = 10;
    const half = ((list.length - 1) * step) / 2;
    list.forEach((h, i) => { h.midY = Math.round(sharedMidY + half - i * step); });
  }

  const routesOut = {};
  for (const { ch, rawPts, hops } of hopList) {
    const pts = [rawPts[0]];
    for (const h of hops) {
      if (h.needsBend) pts.push([h.a[0], h.midY], [h.b[0], h.midY]);
      pts.push(h.b);
    }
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

  const segments = [];
  for (const [edgeId, r] of Object.entries(layout.routes)) {
    for (const leg of r.inLegs) {
      for (let i = 0; i + 1 < leg.points.length; i++) {
        segments.push({ edgeId, owner: `${edgeId}:in:${leg.from}`, p1: leg.points[i], p2: leg.points[i + 1], src: leg.from, dst: null });
      }
    }
    if (r.outLeg) {
      for (let i = 0; i + 1 < r.outLeg.length; i++) {
        segments.push({ edgeId, owner: `${edgeId}:out`, p1: r.outLeg[i], p2: r.outLeg[i + 1], src: null, dst: null });
      }
    }
  }

  let edgeCrossings = 0;
  for (let i = 0; i < segments.length; i++) {
    for (let j = i + 1; j < segments.length; j++) {
      if (segments[i].owner === segments[j].owner) continue;
      if (segmentsIntersect(segments[i].p1, segments[i].p2, segments[j].p1, segments[j].p2)) {
        edgeCrossings++;
      }
    }
  }

  let nodePenetrations = 0;
  for (const seg of segments) {
    for (const [, n] of nodeEntries) {
      if (segmentIntersectsRect(seg.p1, seg.p2, n.x - nodeW / 2, n.y - nodeH / 2, nodeW, nodeH)) {
        nodePenetrations++;
      }
    }
  }

  return { nodeOverlaps, edgeCrossings, nodePenetrations };
}
