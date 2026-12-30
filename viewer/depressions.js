// Finishes the depressions in the browser when a Karttapullautin tile (MVT) is loaded. Karttapullautin draws a 6 m slope
// tick (kind slope) on every depression contour, also on the intermediate ones, of which the map only shows form lines:
//  - ticks are made shorter and never cross the next visible contour
//  - the tick of an intermediate contour is moved to its form line; without a form line its kind becomes slope_intermed
//  - form lines of depressions get kind=depression (for the colour setting)
import { fields, readGeometry, Writer } from "./smoothing.js";

// metres
const LENGTH = 4.5, NEAR = 1;

/** addProtocol("depression", depressions(protocol.tile)): source address depression://<pmtiles address> */
export const depressions = (pmtilesTile) => async (params, abort) => {
  const r = await pmtilesTile({ ...params, url: params.url.replace(/^depression:/, "pmtiles:") }, abort);
  if (r.data?.tiles) return { ...r, data: { ...r.data, tiles: r.data.tiles.map((u) => u.replace(/^pmtiles:/, "depression:")) } };
  const tile = params.url.match(/\/(\d+)\/\d+\/(\d+)$/);
  if (!r.data?.byteLength || !tile) return r;
  return { ...r, data: finishTile(r.data instanceof Uint8Array ? r.data : new Uint8Array(r.data), +tile[1], +tile[2]) };
};

const text = (b) => new TextDecoder().decode(b);
const varints = (b) => {
  const t = [];
  for (let i = 0, v = 0, s = 1; i < b.length; i++) {
    v += (b[i] & 127) * s; s *= 128;
    if (b[i] < 128) { t.push(v); v = 0; s = 1; }
  }
  return t;
};

function readLayer(content) {
  const parts = [...fields(content)];
  return {
    parts, extent: parts.find((o) => o.no === 5)?.value ?? 4096,
    keys: parts.filter((o) => o.no === 3).map((o) => text(o.content)),
    values: parts.filter((o) => o.no === 4).map((o) => o.content),
    features: parts.filter((o) => o.no === 2).map((o) => {
      const k = [...fields(o.content)];
      return { k, tags: varints(k.find((x) => x.no === 2)?.content ?? []), lines: readGeometry(k.find((x) => x.no === 4).content) };
    }),
  };
}

const distance = (p, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], n = dx * dx + dy * dy;
  const t = n ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / n)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};
/** The segment of the feature nearest to p within limit: { d, a, b } or undefined. */
function nearest(p, feature, limit) {
  const [x0, y0, x1, y1] = feature.box ??= boundsOf(feature.lines);
  if (p[0] < x0 - limit || p[0] > x1 + limit || p[1] < y0 - limit || p[1] > y1 + limit) return;
  let best;
  for (const v of feature.lines) for (let i = 1; i < v.length; i++) {
    const d = distance(p, v[i - 1], v[i]);
    if (d <= (best?.d ?? limit)) best = { d, a: v[i - 1], b: v[i] };
  }
  return best;
}
const boundsOf = (lines) => {
  const l = [Infinity, Infinity, -Infinity, -Infinity];
  for (const v of lines) for (const [x, y] of v) {
    l[0] = Math.min(l[0], x); l[1] = Math.min(l[1], y); l[2] = Math.max(l[2], x); l[3] = Math.max(l[3], y);
  }
  return l;
};
const middle = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** First point (0..1) where the segment a->b crosses the features, not right at its start; 1 if it does not. */
function crossing(a, b, features) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = boundsOf([[a, b]]);
  let first = 1;
  for (const k of features) {
    const m = k.box ??= boundsOf(k.lines);
    if (m[0] > l[2] || m[2] < l[0] || m[1] > l[3] || m[3] < l[1]) continue;
    for (const v of k.lines) for (let i = 1; i < v.length; i++) {
      const [px, py] = v[i - 1], ex = v[i][0] - px, ey = v[i][1] - py, n = dx * ey - dy * ex;
      if (!n) continue;
      const t = ((px - a[0]) * ey - (py - a[1]) * ex) / n, u = ((px - a[0]) * dy - (py - a[1]) * dx) / n;
      if (t > 0.2 && t < first && u >= 0 && u <= 1) first = t;
    }
  }
  return first;
}

export function finishTile(bytes, z, y) {
  const layers = [...fields(bytes)].map((k) => ({ ...k, name: k.no === 3 && text([...fields(k.content)].find((o) => o.no === 1).content) }));
  const c = layers.find((t) => t.name === "contour"), f = layers.find((t) => t.name === "formline");
  if (!c) return bytes;
  const contours = readLayer(c.content), forms = f && readLayer(f.content);
  const iKind = contours.keys.indexOf("kind");
  // Value message: a string is field 1
  const names = contours.values.map((b) => { const [k] = fields(b); return k?.no === 1 && k.content ? text(k.content) : undefined; });
  for (const k of contours.features) for (let i = 0; i < k.tags.length; i += 2) if (k.tags[i] === iKind) { k.kind = names[k.tags[i + 1]]; k.iValue = i + 1; }
  const lines = contours.features.filter((k) => k.kind === "slope" && k.lines[0]?.length === 2);
  const intermediate = contours.features.filter((k) => k.kind === "depression_intermed");
  if (!lines.length && !intermediate.length) return bytes;

  const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / 2 ** z)));
  // tile units per metre
  const metre = contours.extent / ((40075016.7 * Math.cos(lat)) / 2 ** z);
  const limit = Math.max(1.5, NEAR * metre), formlines = forms?.features ?? [];

  // form lines of depressions: they are parts of a hidden intermediate contour
  for (const m of formlines) {
    const points = m.lines.flatMap((v) => v.flatMap((p, i) => (i ? [middle(v[i - 1], p), p] : [p])));
    m.depressions = intermediate.find((s) => {
      let n = 0;
      for (const p of points) if (nearest(p, s, limit)) n++;
      return n > 0.8 * points.length;
    });
  }
  const visible = [...contours.features.filter((k) => !/intermed|slope/.test(k.kind)), ...formlines];
  for (const k of lines) {
    let [a, b] = k.lines[0];
    const own = intermediate.find((s) => nearest(a, s, limit)), ownLines = own ? formlines.filter((m) => m.depressions === own) : [];
    if (own && !ownLines.some((m) => nearest(a, m, limit))) {
      // to the longest segment of the form line, on the same side of the contour as the original
      const s = nearest(a, own, limit), side = Math.sign((s.b[0] - s.a[0]) * (b[1] - a[1]) - (s.b[1] - s.a[1]) * (b[0] - a[0]));
      let longest = 0, moved;
      for (const m of ownLines) for (const v of m.lines) for (let i = 1; i < v.length; i++) {
        const p = middle(v[i - 1], v[i]), d = Math.hypot(v[i][0] - v[i - 1][0], v[i][1] - v[i - 1][1]);
        if (d <= longest || p.some((q) => q < 0 || q > contours.extent)) continue;
        const o = nearest(p, own, 2 * limit);
        if (!o) continue;
        const l = Math.hypot(o.b[0] - o.a[0], o.b[1] - o.a[1]) || 1, n = 6 * metre * side;
        longest = d; moved = [p, [p[0] - (n * (o.b[1] - o.a[1])) / l, p[1] + (n * (o.b[0] - o.a[0])) / l]];
      }
      if (moved) [a, b] = moved; else k.newKind = "slope_intermed";
    }
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    // leaves a gap before the next visible contour
    const part = Math.min((LENGTH * metre) / d, 0.6 * crossing(a, b, visible));
    k.moved = [a, [a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part]].map((p) => p.map(Math.round));
  }

  const out = new Writer(bytes.length + 4096);
  for (const t of layers) {
    if (t === c) out.field(3, writeLayer(contours, "slope_intermed", (k, value) => {
      if (k.newKind) k.tags[k.iValue] = value;
      return !!k.moved;
    }));
    else if (t === f && formlines.some((m) => m.depressions)) out.field(3, writeLayer(forms, "depression", (k, value, key) => {
      if (k.depressions) k.tags.push(key, value);
      return !!k.depressions;
    }));
    else out.raw(t.whole);
  }
  return out.finish();
}

/** A layer with changes: change(feature, index of the new value, index of the key kind) -> is the feature rewritten. */
function writeLayer(layer, newValue, change) {
  const out = new Writer(65536);
  let key = layer.keys.indexOf("kind"), i = 0;
  const addKey = key < 0;
  if (addKey) key = layer.keys.length;
  for (const o of layer.parts) {
    if (o.no !== 2) { out.raw(o.whole); continue; }
    const k = layer.features[i++];
    if (!change(k, layer.values.length, key)) { out.raw(o.whole); continue; }
    const feature = new Writer(256), tags = new Writer(16);
    for (const t of k.tags) tags.varint(t);
    for (const x of k.k) {
      if (x.no === 2) continue;
      if (x.no === 4 && k.moved) {
        const g = new Writer(32), [a, b] = k.moved, zz = (v) => ((v << 1) ^ (v >> 31)) >>> 0;
        for (const v of [9, zz(a[0]), zz(a[1]), 10, zz(b[0] - a[0]), zz(b[1] - a[1])]) g.varint(v);
        feature.field(4, g.finish());
      } else feature.raw(x.whole);
    }
    feature.field(2, tags.finish());
    out.field(2, feature.finish());
  }
  const bytes = (s) => new TextEncoder().encode(s), value = new Writer(32);
  if (addKey) out.field(3, bytes("kind"));
  value.field(1, bytes(newValue));
  out.field(4, value.finish());
  return out.finish();
}
