/**
 * Puts a file from the sticker group editor (tools/sticker-groups/) into the app:
 *   npx vite-node scripts/apply-sticker-groups.ts <sticker-groups.json>
 * The file is read the way the app reads it (readStickerGroups): unknown or
 * repeated stickers and empty groups are dropped, stickers no group took go
 * to 기타 — anything changed is listed. The app's old file is kept in
 * output/sticker-groups/backups/ first.
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { formatStickerGroups, LEFTOVER_LABEL, readStickerGroups, type StickerGroupFile } from '../src/domain/stickerChoices';

const source = process.argv[2];
if (!source) {
  console.error('사용법: npx vite-node scripts/apply-sticker-groups.ts <sticker-groups.json>');
  process.exit(1);
}

const raw = JSON.parse(readFileSync(resolve(source), 'utf8')) as StickerGroupFile;
const given = Array.isArray(raw?.groups) ? raw.groups : [];
if (!given.length) {
  console.error('분류가 없어요. 파일을 확인해 주세요.');
  process.exit(1);
}
const sections = readStickerGroups(raw);

const kept = new Set(sections.map((s) => s.label));
const dropped = given.filter((g) => !kept.has(String(g?.label ?? '').trim()));
if (dropped.length) console.warn(`비어 있거나 이름이 없는 분류 ${dropped.length}개를 뺐어요: ${dropped.map((g) => g?.label || '(이름 없음)').join(', ')}`);
const leftover = sections.find((s) => s.label === LEFTOVER_LABEL && !given.some((g) => g?.label === LEFTOVER_LABEL));
if (leftover) console.warn(`어느 분류에도 없는 스티커 ${leftover.kinds.length}개를 '${LEFTOVER_LABEL}'에 넣었어요: ${leftover.kinds.join(', ')}`);
for (const g of given) {
  const s = sections.find((x) => x.label === String(g?.label ?? '').trim());
  if (s && g.cover !== s.cover) console.warn(`'${s.label}'의 대표 아이콘 '${g.cover}'가 그 분류에 없어서 '${s.cover}'로 했어요.`);
}

const target = resolve('src/domain/stickerGroups.json');
const backups = resolve('output/sticker-groups/backups');
mkdirSync(backups, { recursive: true });
copyFileSync(target, `${backups}/stickerGroups-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
writeFileSync(target, formatStickerGroups(sections));
console.log(`분류 ${sections.length}개, 스티커 ${sections.reduce((n, s) => n + s.kinds.length, 0)}개를 적용했어요. (이전 파일: output/sticker-groups/backups/)`);
