// The faint Korea behind a group's island map (docs/plan-group-atlas.md GA4):
//   node scripts/korea-data/build_atlas_outline.mjs
// reads public/korea/admin/sido.json (built by build_admin.py), merges the
// 시도 into one land, simplifies its coast hard (Douglas–Peucker, ~1.2 km) and
// drops the specks, then writes src/assets/koreaOutline.json. It ships with the
// app (about 30 KB, 12 KB gzipped) so the backdrop doesn't wait on the hosted map data.
//
// Merged first (2026-12-07): each 시도 simplified on its own moved its side of
// a shared border differently from its neighbour's, so the land had thin gaps
// along the borders — white tears once a 수도권 day zooms Korea up to ~1200 px
// a degree. Closing by 300 m before the union also seals the slivers the
// source's own borders leave.
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const ClipperLib = createRequire(import.meta.url)('clipper-lib');

const TOLERANCE = 0.012; // degrees (~1.2 km)
const MIN_AREA = 0.001; // square degrees (~10 km²): islets go

const sido = JSON.parse(await readFile('public/korea/admin/sido.json', 'utf8'));

function simplify(ring, tol) {
  const keep = new Array(ring.length).fill(false);
  keep[0] = keep[ring.length - 1] = true;
  const stack = [[0, ring.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [p, q] = [ring[a], ring[b]];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    let [far, at] = [0, -1];
    for (let i = a + 1; i < b; i++) {
      const r = ring[i];
      // A closed ring starts and ends on one point: there, distance to that point.
      const d = len ? Math.abs((q[0] - p[0]) * (p[1] - r[1]) - (p[0] - r[0]) * (q[1] - p[1])) / len : Math.hypot(r[0] - p[0], r[1] - p[1]);
      if (d > far) [far, at] = [d, i];
    }
    if (far > tol) {
      keep[at] = true;
      stack.push([a, at], [at, b]);
    }
  }
  return ring.filter((_, i) => keep[i]);
}

const area = (ring) => Math.abs(ring.reduce((s, p, i) => s + (ring[(i + 1) % ring.length][0] - p[0]) * (ring[(i + 1) % ring.length][1] + p[1]), 0) / 2);

const SCALE = 1e6; // Clipper works in integers: micro-degrees
const SEAL = 0.003 * SCALE; // degrees (~300 m): grown then shrunk back, so a border gap this wide closes

function mergedLand(rings) {
  const toPath = (ring) => ring.map(([lng, lat]) => ({ X: Math.round(lng * SCALE), Y: Math.round(lat * SCALE) }));
  const offset = (paths, by) => {
    const co = new ClipperLib.ClipperOffset(2, 0.25 * SCALE * 1e-4);
    co.AddPaths(paths, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
    const out = new ClipperLib.Paths();
    co.Execute(out, by);
    return out;
  };
  const c = new ClipperLib.Clipper();
  c.AddPaths(rings.map(toPath), ClipperLib.PolyType.ptSubject, true);
  const union = new ClipperLib.Paths();
  c.Execute(ClipperLib.ClipType.ctUnion, union, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  // Holes left inside the land are the gaps between 시도, never lakes at this size: only the outer rings stay.
  return offset(offset(union, SEAL), -SEAL)
    .filter((path) => ClipperLib.Clipper.Orientation(path))
    .map((path) => {
      const ring = path.map((p) => [p.X / SCALE, p.Y / SCALE]);
      return [...ring, ring[0]];
    });
}

const rings = mergedLand(sido.areas.flatMap((a) => a.rings.map((polygon) => polygon[0])))
  .filter((ring) => area(ring) >= MIN_AREA)
  .map((ring) => simplify(ring, TOLERANCE))
  .filter((ring) => ring.length >= 4)
  // Flat [lng, lat, lng, lat, …], three decimals (~100 m): small to ship.
  .map((ring) => ring.flatMap(([lng, lat]) => [Math.round(lng * 1000) / 1000, Math.round(lat * 1000) / 1000]));

const out = { attribution: sido.attribution, rings };
await writeFile('src/assets/koreaOutline.json', `${JSON.stringify(out)}\n`);
console.log(`${rings.length} rings, ${rings.reduce((s, r) => s + r.length / 2, 0)} points, ${JSON.stringify(out).length} bytes`);
