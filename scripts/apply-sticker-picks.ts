/**
 * Puts the stickers picked in the sticker picker (output/sticker-picker-2026-12-12)
 * into the app as place stickers: new place kinds `pick-<pack>-<key>`, sold in
 * the sticker shop's 색다른 장소 스티커 as one group per theme (free for now).
 *
 *   npx vite-node scripts/apply-sticker-picks.ts <sticker-picks.json> [--from <picker folder>]
 *
 * Only when the user hands over a picks file and asks for it. Each chosen PNG is
 * cropped to what's drawn and shrunk to 320px into public/poi-stickers/picks/;
 * its map scale (the same 45%-of-the-square rule as the place stickers) and
 * visible outline are measured; src/domain/pickedPlaceStickers.json gets the
 * groups and every picked sticker. Several packs can be one group: the picks
 * file's `merge` list names them. Applying again replaces the groups; stickers
 * dropped from them stay known, so places that wear one still draw it.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const fromAt = args.indexOf('--from');
const from = resolve(fromAt >= 0 ? args[fromAt + 1] : 'output/sticker-picker-2026-12-12');
const source = args.find((a, i) => !a.startsWith('--') && (fromAt < 0 || i !== fromAt + 1));
if (!source) {
  console.error('사용법: npx vite-node scripts/apply-sticker-picks.ts <sticker-picks.json> [--from <폴더>]');
  process.exit(1);
}

interface Candidate { key: string; label: string; file: string }
interface CandidatePack { id: string; name: string; label: string; color: string; ink: string; stickers: Candidate[] }
interface Picked { label: string; scale: number; bounds: number[] }
/** A group: its name in the shop (`label`), its banner's title, colour and title colour, its stickers. */
interface PickedGroup { label: string; name: string; color: string; ink: string; cover: string; kinds: string[] }
interface PickedFile { groups: PickedGroup[]; stickers: Record<string, Picked> }

const candidates: CandidatePack[] = JSON.parse(readFileSync(join(from, 'candidates.json'), 'utf8')).packs;
const picks = JSON.parse(readFileSync(resolve(source), 'utf8'));
if (picks?.kind !== 'root-in-sticker-picks' || !Array.isArray(picks.packs)) {
  console.error('스티커 고르기 툴에서 내보낸 파일이 아니에요.');
  process.exit(1);
}

const LABEL_MAX = 20;
const OUT = resolve('public/poi-stickers/picks');
const DATA = resolve('src/domain/pickedPlaceStickers.json');
mkdirSync(OUT, { recursive: true });
const kindOf = (pack: string, key: string) => `pick-${pack}-${key.replace(/_/g, '-')}`;

// 1. What was picked, in the picker's order.
const chosen = new Map<string, Candidate[]>();
let unknown = 0;
for (const entry of picks.packs) {
  const pack = candidates.find((c) => c.id === entry?.id);
  if (!pack || !Array.isArray(entry.stickers)) continue;
  const wanted = new Set(entry.stickers);
  const list = pack.stickers.filter((s) => wanted.has(s.key));
  unknown += wanted.size - list.length;
  if (list.length) chosen.set(pack.id, list);
}
if (!chosen.size) {
  console.error('고른 스티커가 없어요.');
  process.exit(1);
}
if (unknown) console.warn(`후보에 없는 스티커 ${unknown}개는 뺐어요.`);

// 2. Groups: one per pack, or several merged (`merge`: [{ packs, label, name }] — the first pack's colours).
const merges: { packs: string[]; label?: string; name?: string }[] = Array.isArray(picks.merge) ? picks.merge.filter((m: { packs?: unknown }) => Array.isArray(m?.packs)) : [];
const groups: PickedFile['groups'] = [];
const jobs: { kind: string; label: string; file: string }[] = [];
const done = new Set<string>();
for (const c of candidates) {
  if (done.has(c.id)) continue;
  const m = merges.find((x) => x.packs.includes(c.id));
  const ids = m ? candidates.map((x) => x.id).filter((id) => m.packs.includes(id)) : [c.id];
  ids.forEach((id) => done.add(id));
  const kinds: string[] = [];
  for (const id of ids) {
    const pack = candidates.find((x) => x.id === id)!;
    for (const s of chosen.get(id) ?? []) {
      const kind = kindOf(id, s.key);
      kinds.push(kind);
      jobs.push({ kind, label: `${pack.label} ${s.label}`, file: join(from, s.file) });
    }
  }
  if (!kinds.length) continue;
  const label = ((typeof m?.label === 'string' && m.label.trim()) || c.label).slice(0, LABEL_MAX);
  const name = ((typeof m?.name === 'string' && m.name.trim()) || c.name).slice(0, LABEL_MAX);
  groups.push({ label, name, color: c.color.toLowerCase(), ink: c.ink.toLowerCase(), cover: kinds[0], kinds });
}

// 3. Crop, shrink and measure each PNG (PIL): scale so the visible area is 45%
// of the 48px square, like the place stickers' scale table, and the outline
// after that scale, as scripts/poi-sticker-bounds.py measures it.
const py = `
import json, sys, math
from PIL import Image
jobs, out = json.load(sys.stdin), {}
BOX, TARGET = 48, 0.45
for j in jobs:
    im = Image.open(j["file"]).convert("RGBA")
    box = im.getchannel("A").getbbox()
    if not box: continue
    pad = round(max(box[2] - box[0], box[3] - box[1]) * 0.03)
    im = im.crop((max(0, box[0] - pad), max(0, box[1] - pad), min(im.width, box[2] + pad), min(im.height, box[3] + pad)))
    if max(im.size) > 320:
        f = 320 / max(im.size)
        im = im.resize((max(1, round(im.width * f)), max(1, round(im.height * f))), Image.LANCZOS)
    im.save(j["dest"], optimize=True)
    w, h = im.size
    alpha = im.getchannel("A").point(lambda a: 255 if a >= 128 else 0)
    fit = BOX / max(w, h)
    area = sum(1 for a in alpha.getdata() if a) * fit * fit
    scale = round(min(1.6, math.sqrt(TARGET * BOX * BOX / max(area, 1))), 6)
    b = alpha.getbbox()
    ox, oy = (BOX - w * fit) / 2, (BOX - h * fit) / 2
    edges = [ox + b[0] * fit, oy + b[1] * fit, ox + b[2] * fit, oy + b[3] * fit]
    out[j["kind"]] = {"scale": scale, "bounds": [math.floor((e - BOX / 2) * scale * 10) / 10 if i < 2 else math.ceil((e - BOX / 2) * scale * 10) / 10 for i, e in enumerate(edges)]}
print(json.dumps(out))
`;
const measured = spawnSync('python3', ['-c', py], {
  input: JSON.stringify(jobs.map((j) => ({ ...j, dest: join(OUT, `${j.kind}.png`) }))),
  encoding: 'utf8',
  maxBuffer: 1 << 24,
});
if (measured.status !== 0) {
  console.error(measured.stderr);
  process.exit(1);
}
const sizes: Record<string, { scale: number; bounds: number[] }> = JSON.parse(measured.stdout);

// 4. The data file: these groups; every sticker ever picked stays known.
const before: PickedFile = existsSync(DATA) ? JSON.parse(readFileSync(DATA, 'utf8')) : { groups: [], stickers: {} };
const stickers: Record<string, Picked> = { ...before.stickers };
for (const j of jobs) if (sizes[j.kind]) stickers[j.kind] = { label: j.label, ...sizes[j.kind] };
const live = groups
  .map((g) => ({ ...g, kinds: g.kinds.filter((k) => stickers[k]) }))
  .filter((g) => g.kinds.length)
  .map((g) => ({ ...g, cover: g.kinds.includes(g.cover) ? g.cover : g.kinds[0] }));
const line = (g: PickedGroup) => `    { "label": ${JSON.stringify(g.label)}, "name": ${JSON.stringify(g.name)}, "color": ${JSON.stringify(g.color)}, "ink": ${JSON.stringify(g.ink)}, "cover": ${JSON.stringify(g.cover)}, "kinds": ${JSON.stringify(g.kinds).replace(/,/g, ', ')} }`;
const entry = ([k, s]: [string, Picked]) => `    ${JSON.stringify(k)}: { "label": ${JSON.stringify(s.label)}, "scale": ${s.scale}, "bounds": ${JSON.stringify(s.bounds).replace(/,/g, ', ')} }`;
writeFileSync(
  DATA,
  `{\n  "groups": [\n${live.map(line).join(',\n')}\n  ],\n  "stickers": {\n${Object.entries(stickers).sort(([a], [b]) => a.localeCompare(b)).map(entry).join(',\n')}\n  }\n}\n`,
);
mkdirSync('output/sticker-picks', { recursive: true });
writeFileSync(`output/sticker-picks/sticker-picks-${new Date().toISOString().replace(/[:.]/g, '-')}.json`, readFileSync(resolve(source)));

console.log(
  `고른 스티커 ${jobs.length}개를 장소 스티커 그룹 ${live.length}개(${live.map((g) => `${g.label} ${g.kinds.length}`).join(', ')})로 넣었어요. (PNG: public/poi-stickers/picks/)`,
);
