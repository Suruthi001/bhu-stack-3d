// Pure logic: no DOM, so it runs in the browser and in `node --test`.
// Coordinates are local metres (x east, y north, z above the site datum).

export const TYPES = {
  S: { name: 'Surface parcel', color: 0x8a9a5b },
  A: { name: 'Apartment / commercial unit', color: 0x3b82f6 },
  C: { name: 'Common area', color: 0x94a3b8 },
  P: { name: 'Parking', color: 0xa855f7 },
  U: { name: 'Underground utility / metro', color: 0xf59e0b },
  E: { name: 'Elevated corridor', color: 0x14b8a6 },
  R: { name: 'Air rights', color: 0x7dd3fc },
};
// Types that must lie inside their parent parcel. Corridors and utilities may cross boundaries.
const CONTAINED = new Set(['A', 'C', 'P', 'R']);

/* ---------- geometry ---------- */
export function signedArea(p) {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += p[j][0] * p[i][1] - p[i][0] * p[j][1];
  return a / 2;
}
export const area = (p) => Math.abs(signedArea(p));
export const ccw = (p) => (signedArea(p) < 0 ? [...p].reverse() : p);

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

export function selfIntersects(p) {
  const n = p.length;
  const hit = (a, b, c, d) => cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (hit(p[i], p[(i + 1) % n], p[j], p[(j + 1) % n])) return true;
    }
  return false;
}

// Ear clipping for simple polygons.
export function triangulate(poly) {
  const v = [...ccw(poly)];
  const out = [];
  let guard = 0;
  while (v.length > 3 && guard++ < 10000) {
    let cut = false;
    for (let i = 0; i < v.length; i++) {
      const a = v[(i + v.length - 1) % v.length], b = v[i], c = v[(i + 1) % v.length];
      const turn = cross(a, b, c);
      if (Math.abs(turn) < 1e-9) { v.splice(i, 1); cut = true; break; }
      if (turn < 0) continue;
      const inside = v.some((q) => q !== a && q !== b && q !== c &&
        cross(a, b, q) >= 0 && cross(b, c, q) >= 0 && cross(c, a, q) >= 0);
      if (inside) continue;
      out.push([a, b, c]);
      v.splice(i, 1);
      cut = true;
      break;
    }
    if (!cut) break;
  }
  if (v.length === 3) out.push([...v]);
  return out;
}

// Sutherland-Hodgman: clip any polygon by a convex CCW window.
export function clipConvex(subject, win) {
  let out = subject;
  for (let i = 0; i < win.length && out.length; i++) {
    const a = win[i], b = win[(i + 1) % win.length];
    const input = out;
    out = [];
    for (let j = 0; j < input.length; j++) {
      const p = input[j], q = input[(j + 1) % input.length];
      const dp = cross(a, b, p), dq = cross(a, b, q);
      if (dp >= 0) out.push(p);
      if (dp * dq < 0) {
        const t = dp / (dp - dq);
        out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
      }
    }
  }
  return out;
}

export function intersectionArea(p, q) {
  let total = 0;
  const tq = triangulate(q);
  for (const a of triangulate(p))
    for (const b of tq) {
      const c = clipConvex(a, b);
      if (c.length >= 3) total += area(c);
    }
  return total;
}

export const volume = (u) => area(u.polygon) * (u.zmax - u.zmin);

/* ---------- georeferencing (local tangent plane, fine at site scale) ---------- */
const M_PER_DEG = 111320;
export function toLonLat([x, y], o) {
  return [o.lon + x / (M_PER_DEG * Math.cos((o.lat * Math.PI) / 180)), o.lat + y / M_PER_DEG];
}
export function toLocal([lon, lat], o) {
  return [(lon - o.lon) * M_PER_DEG * Math.cos((o.lat * Math.PI) / 180), (lat - o.lat) * M_PER_DEG];
}

/* ---------- identifiers ---------- */
const ALNUM = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const GEO32 = '0123456789bcdefghjkmnpqrstuvwxyz';

export function geohash(lat, lon, len) {
  const la = [-90, 90], lo = [-180, 180];
  let out = '', bits = 0, ch = 0, even = true;
  while (out.length < len) {
    const r = even ? lo : la, v = even ? lon : lat, mid = (r[0] + r[1]) / 2;
    ch = ch * 2 + (v >= mid ? 1 : 0);
    r[v >= mid ? 0 : 1] = mid;
    even = !even;
    if (++bits === 5) { out += GEO32[ch]; bits = 0; ch = 0; }
  }
  return out.toUpperCase();
}

// ISO 7064 MOD 37,36 check character.
export function checkChar(s) {
  let p = 36;
  for (const c of s.replace(/-/g, '')) {
    let t = (p + ALNUM.indexOf(c)) % 36 || 36;
    p = (t * 2) % 37;
  }
  return ALNUM[(37 - p) % 36];
}

// DEMO base ID. Official ULPINs are issued by state land-record systems; use theirs when available.
export function demoBaseId(ring, origin) {
  const pts = ring.map((p) => toLonLat(p, origin));
  const lon = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const lat = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  let h = 2166136261;
  for (const c of pts.map((p) => p.map((v) => v.toFixed(7)).join()).join(';'))
    h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return geohash(lat, lon, 11) + h.toString(36).toUpperCase().padStart(3, '0').slice(-3);
}

export function levelCode(level) {
  return level < 0 ? 'B' + String(-level).padStart(2, '0') : 'F' + String(level).padStart(2, '0');
}
export function make3dUlpin(base, type, level, serial) {
  const body = `${base}-${type}-${levelCode(level)}-${String(serial).padStart(3, '0')}`;
  return `${body}-${checkChar(body)}`;
}
export function parse3dUlpin(id) {
  const m = /^([0-9A-Z]{14})-([SACPUER])-([FB])(\d{2})-(\d{3})-([0-9A-Z])$/.exec(id.trim().toUpperCase());
  if (!m) return null;
  const body = m[0].slice(0, -2);
  return { base: m[1], type: m[2], level: (m[3] === 'B' ? -1 : 1) * Number(m[4]), serial: Number(m[5]), valid: checkChar(body) === m[6] };
}

// Assign IDs to units that lack one. Existing IDs are never renumbered.
export function assignIds(model) {
  const used = new Set(model.units.map((u) => u.id).filter(Boolean));
  for (const p of model.parcels) p.id ||= demoBaseId(p.polygon, model.origin);
  for (const u of model.units) {
    if (u.id) continue;
    const parcel = model.parcels.find((p) => p.key === u.parcel);
    let n = 1, id;
    do id = make3dUlpin(parcel.id, u.type, u.level, n++); while (used.has(id));
    used.add(id);
    u.id = id;
  }
  return model;
}

/* ---------- topology validation (rule based) ---------- */
export function validate(model, tol = 0.05) {
  const issues = [];
  const add = (severity, rule, ids, message) => issues.push({ severity, rule, ids, message });
  const bad = new Set();
  const seen = new Set();
  for (const u of model.units) {
    if (seen.has(u.id)) add('error', 'DUPLICATE_ID', [u.id], `${u.name}: ID is used twice`);
    seen.add(u.id);
    if (u.polygon.length < 3 || area(u.polygon) < 0.01 || selfIntersects(u.polygon)) {
      add('error', 'BAD_RING', [u.id], `${u.name}: footprint is degenerate or self-intersecting`);
      bad.add(u);
      continue;
    }
    if (!(u.zmax > u.zmin)) add('error', 'BAD_HEIGHT', [u.id], `${u.name}: top is not above bottom`);
    const parcel = model.parcels.find((p) => p.key === u.parcel);
    if (!parcel) add('error', 'NO_PARCEL', [u.id], `${u.name}: parent parcel is missing`);
    else if (CONTAINED.has(u.type)) {
      const outside = area(u.polygon) - intersectionArea(u.polygon, parcel.polygon);
      if (outside > 0.5) add('error', 'OUTSIDE_PARCEL', [u.id], `${u.name}: ${outside.toFixed(1)} m² extends beyond ${parcel.name}`);
    }
    if (!u.owner) add('warning', 'NO_OWNER', [u.id], `${u.name}: no right holder recorded`);
  }
  for (let i = 0; i < model.units.length; i++)
    for (let j = i + 1; j < model.units.length; j++) {
      const a = model.units[i], b = model.units[j];
      if (bad.has(a) || bad.has(b)) continue;
      const dz = Math.min(a.zmax, b.zmax) - Math.max(a.zmin, b.zmin);
      if (dz <= tol) continue;
      const v = intersectionArea(a.polygon, b.polygon) * dz;
      if (v > 0.5) add('error', 'VOLUME_OVERLAP', [a.id, b.id], `${a.name} and ${b.name} claim the same ${v.toFixed(1)} m³`);
    }
  return issues;
}

/* ---------- vertical parcel delineation ---------- */
export function splitFootprint(footprint, count) {
  const xs = footprint.map((p) => p[0]), ys = footprint.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const alongX = x1 - x0 >= y1 - y0;
  const parts = [];
  for (let i = 0; i < count; i++) {
    const t0 = i / count, t1 = (i + 1) / count;
    const win = alongX
      ? [[x0 + (x1 - x0) * t0, y0], [x0 + (x1 - x0) * t1, y0], [x0 + (x1 - x0) * t1, y1], [x0 + (x1 - x0) * t0, y1]]
      : [[x0, y0 + (y1 - y0) * t0], [x1, y0 + (y1 - y0) * t0], [x1, y0 + (y1 - y0) * t1], [x0, y0 + (y1 - y0) * t1]];
    const c = clipConvex(ccw(footprint), win);
    if (c.length >= 3 && area(c) > 1) parts.push(c);
  }
  return parts;
}

/* ---------- point cloud ---------- */
function rng(seed) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
}

// Synthetic, LiDAR-like scene: sloping ground, two buildings with slab returns, trees.
export function syntheticCloud(seed = 7) {
  const r = rng(seed), pts = [], noise = () => (r() - 0.5) * 0.08;
  const buildings = [{ x: 12, y: 14, w: 22, d: 14, floors: 5 }, { x: 52, y: 36, w: 16, d: 18, floors: 8 }];
  const ground = (x) => x * 0.02;
  for (let x = 0; x < 80; x += 0.8)
    for (let y = 0; y < 70; y += 0.8) {
      if (buildings.some((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.d)) continue;
      pts.push([x, y, ground(x) + noise()]);
    }
  for (const b of buildings) {
    const g = ground(b.x + b.w / 2);
    for (let f = 0; f <= b.floors; f++) {
      const step = f === b.floors ? 0.6 : 1.3;
      for (let x = b.x; x <= b.x + b.w; x += step)
        for (let y = b.y; y <= b.y + b.d; y += step) pts.push([x, y, g + f * 3.1 + noise()]);
    }
    for (let i = 0; i < 1200; i++) {
      const z = g + r() * b.floors * 3.1, t = r() * 2 * (b.w + b.d);
      if (t < b.w) pts.push([b.x + t, b.y, z]);
      else if (t < b.w + b.d) pts.push([b.x + b.w, b.y + t - b.w, z]);
      else if (t < 2 * b.w + b.d) pts.push([b.x + t - b.w - b.d, b.y + b.d, z]);
      else pts.push([b.x, b.y + t - 2 * b.w - b.d, z]);
    }
  }
  for (const [cx, cy] of [[45, 12], [66, 14], [20, 52]])
    for (let i = 0; i < 350; i++) {
      const a = r() * 6.283, d = Math.sqrt(r()) * 3.5;
      pts.push([cx + d * Math.cos(a), cy + d * Math.sin(a), ground(cx) + 2 + r() * 5]);
    }
  return pts;
}

export function parseXYZ(text) {
  return text.split(/\r?\n/).map((l) => l.trim().split(/[\s,;]+/).slice(0, 3).map(Number))
    .filter((p) => p.length === 3 && p.every(Number.isFinite));
}

function hull(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list) => {
    const h = [];
    for (const q of list) {
      while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop();
      h.push(q);
    }
    h.pop();
    return h;
  };
  return half(p).concat(half(p.reverse()));
}

// DEM by morphological opening, then nDSM threshold, connected components and a roof-planarity filter.
export function extractBuildings(points, { cell = 1, window = 31, minHeight = 2.5, minArea = 40 } = {}) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const nx = Math.floor((maxX - minX) / cell) + 1, ny = Math.floor((maxY - minY) / cell) + 1;
  if (!(nx > 0 && ny > 0) || nx * ny > 1e6) throw new Error('Point cloud is empty or too large (limit: 1 km² at 1 m)');
  const lo = new Float64Array(nx * ny).fill(Infinity), hi = new Float64Array(nx * ny).fill(-Infinity);
  const key = (x, y) => Math.floor((y - minY) / cell) * nx + Math.floor((x - minX) / cell);
  for (const [x, y, z] of points) {
    const k = key(x, y);
    lo[k] = Math.min(lo[k], z); hi[k] = Math.max(hi[k], z);
  }
  const rad = Math.floor(window / cell / 2);
  const filter = (src, pick, empty) => {
    let cur = src;
    for (const horizontal of [true, false]) {
      const out = new Float64Array(nx * ny);
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          let best = empty;
          for (let d = -rad; d <= rad; d++) {
            const a = horizontal ? i + d : i, b = horizontal ? j : j + d;
            if (a < 0 || b < 0 || a >= nx || b >= ny) continue;
            const v = cur[b * nx + a];
            if (Number.isFinite(v)) best = pick(best, v);
          }
          out[j * nx + i] = best;
        }
      cur = out;
    }
    return cur;
  };
  const dem = filter(filter(lo, Math.min, Infinity), Math.max, -Infinity);
  const high = Array.from(hi, (v, k) => v - dem[k] > minHeight);
  const done = new Uint8Array(nx * ny);
  const found = [];
  for (let s = 0; s < nx * ny; s++) {
    if (!high[s] || done[s]) continue;
    const cells = [s];
    done[s] = 1;
    for (let q = 0; q < cells.length; q++) {
      const k = cells[q], i = k % nx, j = Math.floor(k / nx);
      for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
        const m = b * nx + a;
        if (a >= 0 && b >= 0 && a < nx && b < ny && high[m] && !done[m]) { done[m] = 1; cells.push(m); }
      }
    }
    if (cells.length * cell * cell < minArea) continue;
    // Roofs are locally planar (flat or pitched); tree canopies are rough.
    let smooth = 0, triples = 0;
    const set = new Set(cells);
    for (const k of cells)
      for (const d of [1, nx]) {
        if (!set.has(k - d) || !set.has(k + d)) continue;
        triples++;
        if (Math.abs(hi[k - d] - 2 * hi[k] + hi[k + d]) < 0.3) smooth++;
      }
    if (!triples || smooth / triples < 0.6) continue;
    const pts = points.filter(([x, y]) => set.has(key(x, y)));
    const ground = cells.reduce((t, k) => t + dem[k], 0) / cells.length;
    const roofs = cells.map((k) => hi[k]).sort((a, b) => a - b);
    const height = roofs[Math.floor(roofs.length / 2)] - ground;
    // Footprint is a convex hull of the points, so L-shaped buildings are over-covered.
    found.push({ footprint: hull(pts.map((p) => [p[0], p[1]])), ground, height, ...segmentFloors(pts, ground, height) });
  }
  return found;
}

// Find floor slabs as peaks in the height histogram; estimate from height if none are visible.
export function segmentFloors(points, ground, height, storey = 3) {
  const bin = 0.2, h = new Array(Math.ceil((height + 1) / bin) + 1).fill(0);
  for (const p of points) {
    const i = Math.round((p[2] - ground) / bin);
    if (i >= 0 && i < h.length) h[i]++;
  }
  const mean = h.reduce((a, b) => a + b, 0) / h.length;
  const slabs = [];
  h.forEach((v, i) => {
    if (v < mean * 2.5 || v < (h[i - 1] || 0) || v < (h[i + 1] || 0)) return;
    const z = i * bin;
    if (!slabs.length || z - slabs[slabs.length - 1] > 2.2) slabs.push(z);
  });
  const roofSeen = slabs.length && Math.abs(slabs[slabs.length - 1] - height) < 0.6;
  if (slabs.length >= 3 && roofSeen) return { floors: slabs.length - 1, levels: slabs, method: 'slab peaks' };
  const floors = Math.max(1, Math.round(height / storey));
  return { floors, levels: Array.from({ length: floors + 1 }, (_, i) => (i * height) / floors), method: 'height estimate' };
}

/* ---------- interchange ---------- */
export function toGeoJSON(model) {
  const poly = (ring) => {
    const c = ccw(ring).map((p) => toLonLat(p, model.origin));
    return { type: 'Polygon', coordinates: [[...c, c[0]]] };
  };
  return {
    type: 'FeatureCollection',
    features: [
      ...model.parcels.map((p) => ({ type: 'Feature', geometry: poly(p.polygon), properties: { kind: 'parcel', ulpin: p.id, name: p.name } })),
      ...model.units.map((u) => ({ type: 'Feature', geometry: poly(u.polygon), properties: {
        kind: 'unit', ulpin3d: u.id, name: u.name, type: u.type, level: u.level, zmin: u.zmin, zmax: u.zmax,
        owner: u.owner, right: u.right, parcel: u.parcel } })),
    ],
  };
}

export function toCityJSON(model) {
  const vertices = [], index = new Map(), objects = {};
  const vid = (x, y, z) => {
    const v = [x, y, z].map((n) => Math.round(n * 1000));
    const k = v.join();
    if (!index.has(k)) { index.set(k, vertices.length); vertices.push(v); }
    return index.get(k);
  };
  for (const u of model.units) {
    const ring = ccw(u.polygon);
    const top = ring.map((p) => vid(p[0], p[1], u.zmax));
    const bot = ring.map((p) => vid(p[0], p[1], u.zmin));
    const faces = [[top], [[...bot].reverse()]];
    ring.forEach((_, i) => {
      const j = (i + 1) % ring.length;
      faces.push([[bot[i], bot[j], top[j], top[i]]]);
    });
    objects[u.id] = { type: 'OtherConstruction', attributes: { name: u.name, unitType: TYPES[u.type].name, owner: u.owner, right: u.right },
      geometry: [{ type: 'Solid', lod: '1', boundaries: [faces] }] };
  }
  // Local engineering coordinates; the site origin is stored in the title.
  return { type: 'CityJSON', version: '2.0', transform: { scale: [0.001, 0.001, 0.001], translate: [0, 0, 0] },
    metadata: { title: `Local metres from lat ${model.origin.lat}, lon ${model.origin.lon}` }, CityObjects: objects, vertices };
}

// Parcels are features with Polygon geometry in lon/lat (outer ring only).
export function parcelsFromGeoJSON(gj) {
  const feats = (gj.features || []).filter((f) => f.geometry?.type === 'Polygon' && f.properties?.kind !== 'unit');
  if (!feats.length) throw new Error('No Polygon parcels found');
  const [lon, lat] = feats[0].geometry.coordinates[0][0];
  const origin = { lat, lon };
  const parcels = feats.map((f, i) => {
    const ring = f.geometry.coordinates[0].map((c) => toLocal(c, origin));
    ring.pop();
    return { key: 'P' + (i + 1), name: f.properties?.name || `Parcel ${i + 1}`, polygon: ring, id: /^[0-9A-Z]{14}$/.test(f.properties?.ulpin) ? f.properties.ulpin : '' };
  });
  return { origin, parcels, units: [] };
}

/* ---------- sample site ---------- */
export const rect = (x, y, w, d) => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];

export function sampleModel() {
  const model = {
    origin: { lat: 9.9252, lon: 78.1198 },
    parcels: [
      { key: 'P1', name: 'Parcel A (residential)', polygon: rect(0, 0, 40, 34) },
      { key: 'P2', name: 'Parcel B (commercial)', polygon: rect(48, 0, 34, 34) },
    ],
    units: [],
  };
  const unit = (name, type, parcel, level, polygon, zmin, zmax, owner, right = 'Ownership') =>
    model.units.push({ name, type, parcel, level, polygon, zmin, zmax, owner, right });
  for (let f = 0; f < 5; f++) {
    splitFootprint(rect(8, 8, 24, 16), 2).forEach((p, i) =>
      unit(`Flat ${f + 1}0${i + 1}`, 'A', 'P1', f, p, f * 3.1, (f + 1) * 3.1, `Demo owner ${f * 2 + i + 1}`));
  }
  unit('Basement parking', 'P', 'P1', -1, rect(6, 6, 28, 20), -3.5, 0, 'Residents association', 'Common ownership');
  unit('Terrace air rights', 'R', 'P1', 5, rect(8, 8, 24, 16), 15.5, 22, 'Demo developer', 'Development right');
  for (let f = 0; f < 3; f++)
    unit(`Commercial floor ${f}`, 'A', 'P2', f, rect(54, 6, 22, 22), f * 4, (f + 1) * 4, `Demo business ${f + 1}`, f ? 'Leasehold' : 'Ownership');
  unit('Metro tunnel', 'U', 'P1', -3, rect(-6, 13, 94, 7), -15, -9, 'Metro authority', 'Subsurface easement');
  unit('Water main', 'U', 'P1', -1, rect(-6, 1, 94, 1.5), -2.5, -1, 'Water board', 'Utility easement');
  unit('Elevated corridor', 'E', 'P1', 4, rect(-6, 36, 94, 8), 11, 14, 'Highways department', 'Air-space easement');
  return assignIds(model);
}
