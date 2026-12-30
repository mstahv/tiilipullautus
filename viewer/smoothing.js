// Smooths the contours in the browser: MapLibre always draws lines as straight segments, so the vertices of the
// contours and form lines of a tile (MVT) are joined with Bezier curves here before the map gets the tile. A contour
// still goes through its original vertices. Used by sources with the address smooth://<pmtiles address>.
// Also has the small MVT (protobuf) reader and writer that depressions.js and terrain.js use.
const LAYERS = new Set(["contour", "formline"]);
// coordinates at double precision (extent 4096 -> 8192, the precision MapLibre works with)
const PRECISION = 2;
// parts per segment; more would make the rounding of the coordinates (15 cm) visible
const MAX_PARTS = 8;

/** addProtocol("smooth", smooth(loader)); loader is like protocol.tile and takes a pmtiles:// address */
export const smooth = (pmtilesTile) => async (params, abort) => {
  const r = await pmtilesTile({ ...params, url: params.url.replace(/^smooth:/, "pmtiles:") }, abort);
  if (r.data?.tiles) return { ...r, data: { ...r.data, tiles: r.data.tiles.map((u) => u.replace(/^pmtiles:/, "smooth:")) } };
  if (!r.data?.byteLength) return r;
  return { ...r, data: smoothTile(r.data instanceof Uint8Array ? r.data : new Uint8Array(r.data)) };
};

/** An MVT tile with the lines of LAYERS smoothed; everything else byte for byte. */
export function smoothTile(bytes) {
  const out = new Writer(bytes.length * 3);
  for (const k of fields(bytes)) {
    if (k.no === 3 && LAYERS.has(layerName(k.content))) out.field(3, smoothLayer(k.content));
    else out.raw(k.whole);
  }
  return out.finish();
}

const layerName = (layer) => {
  for (const k of fields(layer)) if (k.no === 1) return new TextDecoder().decode(k.content);
};

function smoothLayer(layer) {
  const parts = [...fields(layer)];
  const extent = parts.find((k) => k.no === 5)?.value ?? 4096;
  const out = new Writer(layer.length * 3);
  for (const k of parts) {
    if (k.no === 2) out.field(2, smoothFeature(k.content, extent));
    else if (k.no !== 5) out.raw(k.whole);
  }
  out.varint(5 << 3);
  out.varint(extent * PRECISION);
  return out.finish();
}

function smoothFeature(feature, extent) {
  const parts = [...fields(feature)];
  const line = parts.find((k) => k.no === 3)?.value === 2;
  const out = new Writer(feature.length * 4);
  for (const k of parts) {
    if (k.no !== 4) { out.raw(k.whole); continue; }
    const lines = readGeometry(k.content);
    out.field(4, line ? writeLines(lines.map((v) => smoothLine(v, extent)))
      : scaleGeometry(k.content));
  }
  return out.finish();
}

/** The line [[x, y], ...] as Bezier curves. The seam of a closed line is smoothed like any other vertex. */
export function smoothLine(line, extent) {
  const p = line.filter((q, i) => !i || q[0] !== line[i - 1][0] || q[1] !== line[i - 1][1]);
  if (p.length < 3) return line;
  // The point where the line crosses the tile edge becomes a vertex with the direction of its segment: the neighbouring
  // tile has the same segment but not the vertices after it, so this makes the curves meet at the edge.
  const q = [], directions = [];
  p.forEach((a, i) => {
    q.push(a); directions.push(null);
    const b = p[i + 1];
    if (!b) return;
    const crossings = [];
    for (const axis of [0, 1]) for (const limit of [0, extent]) {
      const s = (limit - a[axis]) / (b[axis] - a[axis]);
      if (s > 0 && s < 1) crossings.push(s);
    }
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (const s of crossings.sort((m, n) => m - n)) {
      q.push([a[0] + s * (b[0] - a[0]), a[1] + s * (b[1] - a[1])]);
      directions.push([(b[0] - a[0]) / d, (b[1] - a[1]) / d]);
    }
  });
  const n = q.length, closed = q[0][0] === q[n - 1][0] && q[0][1] === q[n - 1][1];
  const segment = (i) => {
    const dx = q[i + 1][0] - q[i][0], dy = q[i + 1][1] - q[i][1], d = Math.hypot(dx, dy) || 1e-9;
    return [dx / d, dy / d, d];
  };
  // direction at a vertex: that of the adjacent segments, the shorter one weighing more
  for (let i = 0; i < n; i++) {
    if (directions[i]) continue;
    const e = i ? segment(i - 1) : closed ? segment(n - 2) : null;
    const s = i < n - 1 ? segment(i) : closed ? segment(0) : null;
    if (!e || !s) { const v = e ?? s; directions[i] = [v[0], v[1]]; continue; }
    const w = e[2] + s[2];
    directions[i] = [(e[0] * s[2] + s[0] * e[2]) / w, (e[1] * s[2] + s[1] * e[2]) / w];
  }
  const out = [q[0]];
  for (let i = 0; i < n - 1; i++) {
    const [a, b, ta, tb] = [q[i], q[i + 1], directions[i], directions[i + 1]];
    const [ux, uy, d] = segment(i);
    // number of parts by the bend and length of the curve
    const bend = Math.abs(ta[0] * uy - ta[1] * ux) + Math.abs(tb[0] * uy - tb[1] * ux);
    const count = Math.max(1, Math.min(MAX_PARTS, Math.ceil(bend * 8), Math.floor(d / 1.5)));
    const h = d / 3, c1 = [a[0] + ta[0] * h, a[1] + ta[1] * h], c2 = [b[0] - tb[0] * h, b[1] - tb[1] * h];
    for (let j = 1; j < count; j++) {
      const s = j / count, r = 1 - s, k0 = r * r * r, k1 = 3 * r * r * s, k2 = 3 * r * s * s, k3 = s * s * s;
      out.push([k0 * a[0] + k1 * c1[0] + k2 * c2[0] + k3 * b[0], k0 * a[1] + k1 * c1[1] + k2 * c2[1] + k3 * b[1]]);
    }
    out.push(b);
  }
  return out;
}

// --- MVT geometry ---
const unzigzag = (v) => (v >>> 1) ^ -(v & 1);
const zigzag = (v) => ((v << 1) ^ (v >> 31)) >>> 0;

export function readGeometry(b) {
  const lines = [], l = new Reader(b);
  let x = 0, y = 0;
  while (l.i < b.length) {
    const c = l.varint(), command = c & 7;
    if (command === 7) continue;
    for (let m = c >>> 3; m > 0; m--) {
      x += unzigzag(l.varint()); y += unzigzag(l.varint());
      if (command === 1) lines.push([]);
      lines.at(-1).push([x, y]);
    }
  }
  return lines;
}

function writeLines(lines) {
  const k = new Writer(1024);
  let x = 0, y = 0;
  for (const v of lines) {
    const p = [];
    for (const [a, b] of v) {
      const c = [Math.round(a * PRECISION), Math.round(b * PRECISION)], e = p.at(-1);
      if (!e || e[0] !== c[0] || e[1] !== c[1]) p.push(c);
    }
    if (p.length < 2) continue;
    p.forEach(([a, b], i) => {
      if (i === 0) k.varint((1 << 3) | 1);
      if (i === 1) k.varint(((p.length - 1) << 3) | 2);
      k.varint(zigzag(a - x)); k.varint(zigzag(b - y));
      x = a; y = b;
    });
  }
  return k.finish();
}

/** Something else than a line in the same layer: only the coordinates to the new precision. */
function scaleGeometry(b) {
  const k = new Writer(b.length * 2), l = new Reader(b);
  while (l.i < b.length) {
    const c = l.varint();
    k.varint(c);
    if ((c & 7) !== 7) for (let m = (c >>> 3) * 2; m > 0; m--) k.varint(zigzag(unzigzag(l.varint()) * PRECISION));
  }
  return k.finish();
}

// --- protobuf ---
class Reader {
  constructor(b) { this.b = b; this.i = 0; }
  varint() {
    let v = 0, factor = 1, t;
    do { t = this.b[this.i++]; v += (t & 127) * factor; factor *= 128; } while (t & 128);
    return v;
  }
}

/** Fields of a message: no, whole (the bytes with the tag), and content (length-delimited) or value (varint). */
export function* fields(b) {
  const l = new Reader(b);
  while (l.i < b.length) {
    const start = l.i, tag = l.varint(), k = { no: tag >>> 3 };
    switch (tag & 7) {
      case 0: k.value = l.varint(); break;
      case 1: l.i += 8; break;
      case 2: { const n = l.varint(); k.content = b.subarray(l.i, l.i + n); l.i += n; break; }
      case 5: l.i += 4; break;
      default: throw new Error("invalid MVT tile");
    }
    k.whole = b.subarray(start, l.i);
    yield k;
  }
}

export class Writer {
  constructor(n) { this.b = new Uint8Array(Math.max(16, n)); this.i = 0; }
  reserve(n) {
    if (this.i + n <= this.b.length) return;
    const bigger = new Uint8Array(Math.max(this.b.length * 2, this.i + n));
    bigger.set(this.b); this.b = bigger;
  }
  varint(v) {
    this.reserve(10);
    while (v > 127) { this.b[this.i++] = (v % 128) | 128; v = Math.floor(v / 128); }
    this.b[this.i++] = v;
  }
  raw(t) { this.reserve(t.length); this.b.set(t, this.i); this.i += t.length; }
  field(no, t) { this.varint((no << 3) | 2); this.varint(t.length); this.raw(t); }
  finish() { return this.b.subarray(0, this.i).slice(); }
}
