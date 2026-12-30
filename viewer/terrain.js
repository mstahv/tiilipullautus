// Terrain model from the contours, in the browser (three-d.js): the heights of the contours in a Karttapullautin tile
// (MVT) are drawn on a grid and the space between them is interpolated with a smooth surface (thin plate in tension,
// multigrid). Contours of the neighbouring tiles are included as a margin, so that the tiles meet at their edges. The
// result is a terrarium-encoded raster-dem tile. The contours start at zoom 13: the farther tiles of a tilted view
// (z11-12) are put together from z13 tiles. Optionally small zooms and areas without contours come from Mapterhorn.
import { fields, readGeometry } from "./smoothing.js";

// cells along the side of a tile (z14: about 4.8 m)
const N = 256;
// cells of margin from the neighbouring tiles
const MARGIN = 48;
const SIZE = N + 2 * MARGIN;
// pixels of the resulting tile (as in Mapterhorn: MapLibre wants neighbours of the same size)
const TILE = 512;
// 0 = smooth plate (overshoots), 1 = Laplace (flat tops)
const TENSION = 0.25;
export const MAPTERHORN = "https://tiles.mapterhorn.com";

/** Contours [{ ele, lines }] of the contour layer of an MVT tile, coordinates 0..1. */
export function readContours(bytes) {
  const result = [];
  for (const k of fields(bytes)) {
    if (k.no !== 3) continue;
    const parts = [...fields(k.content)];
    const text = (b) => new TextDecoder().decode(b);
    if (text(parts.find((o) => o.no === 1).content) !== "contour") continue;
    const keys = parts.filter((o) => o.no === 3).map((o) => text(o.content));
    const values = parts.filter((o) => o.no === 4).map((o) => number(o.content));
    const extent = parts.find((o) => o.no === 5)?.value ?? 4096, ele = keys.indexOf("ele");
    for (const o of parts) {
      if (o.no !== 2) continue;
      const feature = [...fields(o.content)], tags = varints(feature.find((x) => x.no === 2)?.content ?? []);
      let h;
      for (let i = 0; i < tags.length; i += 2) if (tags[i] === ele) h = values[tags[i + 1]];
      if (!Number.isFinite(h)) continue;
      result.push({ ele: h, lines: readGeometry(feature.find((x) => x.no === 4).content).map((v) => v.map(([x, y]) => [x / extent, y / extent])) });
    }
  }
  return result;
}

function varints(b) {
  const t = [];
  for (let i = 0; i < b.length;) { let v = 0, m = 1, c; do { c = b[i++]; v += (c & 127) * m; m *= 128; } while (c & 128); t.push(v); }
  return t;
}

/** MVT Value -> number (float, double, int, uint, sint), others undefined. */
function number(b) {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
  switch (b[0]) {
    case 0x15: return d.getFloat32(1, true);
    case 0x19: return d.getFloat64(1, true);
    case 0x20: case 0x28: return varints(b.subarray(1))[0];
    case 0x30: { const v = varints(b.subarray(1))[0]; return v % 2 ? -(v + 1) / 2 : v / 2; }
  }
}

/** Heights (SIZE x SIZE, Float32Array) from parts { contours, x, y, size }: position and side of the part in cells.
 *  null without contours. */
export function heights(parts) {
  const sum = new Float32Array(SIZE * SIZE), count = new Float32Array(SIZE * SIZE);
  let hits = 0;
  for (const { contours, x: ox, y: oy, size } of parts) {
    for (const { ele, lines } of contours ?? []) for (const v of lines) for (let i = 1; i < v.length; i++) {
      const ax = v[i - 1][0] * size + ox, ay = v[i - 1][1] * size + oy, bx = v[i][0] * size + ox, by = v[i][1] * size + oy;
      if (Math.max(ax, bx) < 0 || Math.max(ay, by) < 0 || Math.min(ax, bx) >= SIZE || Math.min(ay, by) >= SIZE) continue;
      const n = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) * 2) || 1;
      for (let s = 0; s < n; s++) {
        const x = Math.floor(ax + (bx - ax) * s / n), y = Math.floor(ay + (by - ay) * s / n);
        if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) continue;
        sum[y * SIZE + x] += ele; count[y * SIZE + x]++; hits++;
      }
    }
  }
  return hits ? solve(sum, count, SIZE) : null;
}

/** Unknown cells from a coarse grid to a fine one: the coarse solution is the first guess, then SOR iterations. */
function solve(sum, count, n) {
  const u = new Float32Array(n * n);
  let missing = false;
  for (let i = 0; i < u.length; i++) if (count[i]) u[i] = sum[i] / count[i]; else missing = true;
  if (!missing || n < 2) return u;
  const m = Math.ceil(n / 2), s2 = new Float32Array(m * m), m2 = new Float32Array(m * m);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x, j = (y >> 1) * m + (x >> 1);
    if (count[i]) { s2[j] += u[i]; m2[j]++; }
  }
  const coarse = solve(s2, m2, m);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (!count[y * n + x]) u[y * n + x] = sample(coarse, m, (x - 0.5) / 2, (y - 0.5) / 2);
  }
  const T = TENSION, B = 1 - T, W = 1.3, divisor = 20 * B + 4 * T;
  for (let round = 0; round < 24; round++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x;
    if (count[i]) continue;
    if (x > 1 && y > 1 && x < n - 2 && y < n - 2) {
      const l = u[i - 1] + u[i + 1] + u[i - n] + u[i + n];
      const k = u[i - n - 1] + u[i - n + 1] + u[i + n - 1] + u[i + n + 1];
      const p = u[i - 2] + u[i + 2] + u[i - 2 * n] + u[i + 2 * n];
      u[i] += W * ((B * (8 * l - 2 * k - p) + T * l) / divisor - u[i]);
    } else {
      const a = u[y * n + Math.max(0, x - 1)] + u[y * n + Math.min(n - 1, x + 1)]
        + u[Math.max(0, y - 1) * n + x] + u[Math.min(n - 1, y + 1) * n + x];
      u[i] = a / 4;
    }
  }
  return u;
}

/** Bilinear sample of an n x n grid (cell centres at integers). */
function sample(u, n, x, y) {
  x = Math.min(n - 1, Math.max(0, x)); y = Math.min(n - 1, Math.max(0, y));
  const x0 = Math.min(n - 1, Math.floor(x)), y0 = Math.min(n - 1, Math.floor(y)), x1 = Math.min(n - 1, x0 + 1), y1 = Math.min(n - 1, y0 + 1);
  const fx = x - x0, fy = y - y0;
  return (u[y0 * n + x0] * (1 - fx) + u[y0 * n + x1] * fx) * (1 - fy) + (u[y1 * n + x0] * (1 - fx) + u[y1 * n + x1] * fx) * fy;
}

/** Heights of TILE x TILE pixels; part: a part of the tile { x, y, size } (0..1), by default all of it. */
export function tileHeights(u, { x: ox, y: oy, size } = { x: 0, y: 0, size: 1 }) {
  const h = new Float32Array(TILE * TILE), s = N * size / TILE;
  for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
    h[y * TILE + x] = sample(u, SIZE, MARGIN + ox * N + (x + 0.5) * s - 0.5, MARGIN + oy * N + (y + 0.5) * s - 0.5);
  }
  return h;
}

function terrarium(h) {
  const p = new Uint8ClampedArray(h.length * 4);
  for (let i = 0; i < h.length; i++) {
    const v = Math.max(0, h[i] + 32768);
    p[4 * i] = v >> 8; p[4 * i + 1] = v & 255; p[4 * i + 2] = Math.floor((v % 1) * 256); p[4 * i + 3] = 255;
  }
  return new ImageData(p, TILE, TILE);
}

// smallest zoom put together from contours
const COARSEST = 11;

/** Heights of tile z/x/y from contours (SIZE x SIZE) or null. get(z, x, y): contours of a tile, minZoom: their smallest zoom. */
export async function fromContours(get, minZoom, z, x, y) {
  const zk = Math.max(z, minZoom), split = 2 ** (zk - z), size = N / split, ring = Math.ceil(MARGIN / size), requests = [];
  for (let j = -ring; j < split + ring; j++) for (let i = -ring; i < split + ring; i++) {
    requests.push(get(zk, x * split + i, y * split + j).then((contours) => ({ contours, x: MARGIN + i * size, y: MARGIN + j * size, size })));
  }
  return heights(await Promise.all(requests));
}

/** addProtocol("contourterrain", contourTerrain(archive)); tiles contourterrain://{z}/{x}/{y}, or contourterrain://m/{z}/{x}/{y}
 *  if missing ones may be fetched from Mapterhorn. archive: pmtiles.PMTiles */
export function contourTerrain(archive) {
  // tiles already read: the same tile is in the neighbourhood of several terrain tiles
  const memory = new Map();
  const contours = (z, x, y) => {
    const key = `${z}/${x}/${y}`;
    if (!memory.has(key)) {
      const p = archive.getZxy(z, x, y).then((r) => (r ? readContours(new Uint8Array(r.data)) : null));
      p.catch(() => memory.delete(key));
      memory.set(key, p);
      if (memory.size > 300) memory.delete(memory.keys().next().value);
    }
    return memory.get(key);
  };
  return async ({ url }, abort) => {
    const parts = url.replace("contourterrain://", "").split("/"), mapterhorn = parts[0] === "m";
    const [z, x, y] = parts.slice(-3).map(Number), { minZoom } = await archive.getHeader();
    const image = async (h) => ({ data: await createImageBitmap(terrarium(h)) });
    if (mapterhorn && (z < minZoom || !(await contours(z, x, y))?.length)) {
      const r = await fetch(`${MAPTERHORN}/${z}/${x}/${y}.webp`, { signal: abort.signal });
      if (!r.ok) throw new Error(`Mapterhorn ${r.status}`);
      return { data: await r.arrayBuffer() };
    }
    // in the middle of a large lake there are no contours nearby: height from a coarser tile, 0 at sea
    for (let zz = z; zz >= COARSEST; zz = zz > minZoom ? minZoom - 1 : zz - 1) {
      const split = 2 ** (z - zz), px = Math.floor(x / split), py = Math.floor(y / split);
      const u = await fromContours(contours, minZoom, zz, px, py);
      abort.signal.throwIfAborted();
      if (u) return image(tileHeights(u, { x: x / split - px, y: y / split - py, size: 1 / split }));
    }
    return image(new Float32Array(TILE * TILE));
  };
}
