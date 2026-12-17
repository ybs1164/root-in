import { dateKey } from '../domain/diary';
import type { Group, GroupMember, GroupPing } from '../domain/groups';
import { GROUP_LIMITS, firstFreeColor, photoKey } from '../domain/groups';
import type { GalleryPhoto } from '../domain/gallery';
import type { GroupService } from '../services/groupService';
import { COMMENT_MAX, type FeedItem, type FeedRef, type MetPair } from '../domain/gallery';
import { getDisplayName } from '../lib/currentUser';
import type { DayDecor } from '../domain/decor';
import type { PlaceKind } from '../domain/placeKinds';
import type { LiveEvent, LiveNote } from '../services/groupLive';

const DEMO_IDS = ['dev-group-user-1', 'dev-group-user-2'];
/** What a demo member says back a moment after I write (so the live 대화 and comments can be seen with one phone). */
const DEMO_REPLIES = ['좋다!', 'ㅋㅋㅋ', '나도 갈래', '사진 더 보내 줘', '어디야?'];
const DEMO_REPLY_MS = 2500;
const DEMO_PLACES = [['광화문', '서촌 카페', '통인시장'], ['명동성당', '남대문시장', '을지로 노가리골목']];
/** The sticker each demo place was sent with (one a picked place sticker, as from 스티커 선택). */
const DEMO_KINDS: PlaceKind[][] = [['pick-palace-gate', 'cafe', 'market'], ['church', 'market', 'bar']];

/**
 * A stand-in for a photo sent from the camera: a little drawn scene (sky,
 * sun, hills) as an SVG data URL, so the demo works offline. The first demo
 * member's last place has none (a place they didn't photograph); the
 * second's does, so a photo shows over a face too.
 */
function demoPhoto(member: number, step: number): string | undefined {
  if (member === 0 && step === 2) return undefined;
  const hue = [205, 25, 140, 330][(member * 2 + step) % 4];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(${hue} 70% 78%)"/><stop offset="1" stop-color="hsl(${hue + 30} 80% 92%)"/></linearGradient></defs><rect width="120" height="120" fill="url(#s)"/><circle cx="${40 + step * 30}" cy="42" r="14" fill="hsl(45 95% 70%)"/><path d="M0 92 Q30 64 60 88 T120 80 V120 H0Z" fill="hsl(${hue + 90} 35% 52%)"/><path d="M0 104 Q40 86 80 102 T120 98 V120 H0Z" fill="hsl(${hue + 90} 40% 38%)"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const demoTarget = (groups: Group[]): Group | undefined =>
  groups.find((g) => g.name.replace(/\s/g, '') === '마이그룹') ?? groups.find((g) => g.mine) ?? groups[0];

/** YYYY-MM-DD `back` days before `day`. */
function daysBefore(day: string, back: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const t = new Date(y, m - 1, d - back);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}

/**
 * Whether demo member `i` walked on `day`: only the last ten days up to
 * `today`, and not every one of those (a group's calendar shows gaps).
 */
export function demoWalked(i: number, day: string, today: string): boolean {
  const back = dayNumber(today) - dayNumber(day);
  if (back < 0 || back >= 10) return false;
  return back === 0 || (dayNumber(day) + i * 2) % 3 !== 0;
}

/** Whole days since 1970 for a YYYY-MM-DD (local), to vary the demo by day. */
function dayNumber(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

/** The demo members' photos in the gallery: today's (as on the map) and a few from the days before. */
export function demoGalleryPhotos(groupId: string, day: string): GalleryPhoto[] {
  const photos: GalleryPhoto[] = [];
  [0, 1, 3].forEach((back, d) => {
    const on = daysBefore(day, back);
    for (let i = 0; i < 2; i++) {
      for (let step = 0; step < 3; step++) {
        if (back > 0 && (step + d + i) % 2) continue;
        const url = demoPhoto(i, (step + d) % 3) ?? demoPhoto(i, 0);
        if (!url) continue;
        photos.push({
          id: `demo-${back}-${i}-${step}`, groupId, userId: DEMO_IDS[i], day: on,
          at: new Date(`${on}T${['09:30', '11:00', '14:00'][step]}:00+09:00`).toISOString(),
          // Keyed like the map keys the same drawing, so its comments and doodles follow it here.
          name: DEMO_PLACES[i][step], path: photoKey(url) ?? `demo/${back}-${i}-${step}`, url,
        });
      }
    }
  });
  return photos;
}

/** Local development fixtures only; no accounts or memberships are written to Supabase. */
export function withGroupDemoMembers(groups: Group[], day: string, today: string = day): Group[] {
  const target = demoTarget(groups);
  if (!target) return groups;
  const members = target.members.filter((m) => !DEMO_IDS.includes(m.userId));
  const center = members.flatMap((m) => m.pings)[0]?.center ?? [126.978, 37.5665];
  const used = new Set(members.map((m) => m.slot));
  const demos: GroupMember[] = [];
  const colors: number[] = [];
  for (let i = 0; i < 2 && members.length + demos.length < GROUP_LIMITS.members; i++) {
    const slot = Array.from({ length: GROUP_LIMITS.members }, (_, n) => n).find((n) => !used.has(n));
    if (slot === undefined) break;
    used.add(slot);
    // Like joining: the first colour nobody has.
    const color = firstFreeColor([...members, ...colors.map((c) => ({ color: c }))]) ?? slot;
    colors.push(color);
    // Its colour stays its own on the days it's away.
    if (!demoWalked(i, day, today)) continue;
    // Each day its own: the walk drifts and shortens, so paging a group's days shows a change.
    const shift = dayNumber(day) % 4;
    const steps = [0, 1, 2].slice(0, 3 - ((shift + i) % 3));
    const pings: GroupPing[] = steps.map((step) => ({
        at: new Date(`${day}T${['09:30', '11:00', '14:00'][step]}:00+09:00`).toISOString(),
        center: [
          center[0] + (i === 0 ? 1 : -1) * (0.002 + step * 0.003) + shift * 0.003,
          center[1] + (i === 0 ? 1 : -1) * (0.001 + step * 0.002) - shift * 0.002,
        ],
        name: DEMO_PLACES[i][(step + shift) % 3],
        kind: DEMO_KINDS[i][(step + shift) % 3],
        photo: demoPhoto(i, step),
      }));
    // The first one sends a second photo from their first place twenty
    // minutes on: the same place, so its photos stack on one ping (and its stickers, one a row down).
    const first = pings[0];
    if (i === 0 && first?.photo) pings.splice(1, 0, { ...first, at: new Date(Date.parse(first.at) + 20 * 60_000).toISOString(), photo: demoPhoto(i, 3), kind: DEMO_KINDS[i][(shift + 1) % 3] });
    demos.push({ userId: DEMO_IDS[i], slot, color, nickname: `더미 유저 ${i + 1}`, alias: null, photo: null, pings });
  }
  return groups.map((g) => g.id === target.id ? { ...g, members: [...members, ...demos] } : g);
}

/** The demo members' first photos as the demo 대화 shows them (the same drawings as on the map, so comments match). */
function demoFeedPhotos() {
  return [0, 1].map((i) => {
    const photo = demoPhoto(i, 0)!;
    return { id: `demo-f${i}`, userId: DEMO_IDS[i], at: new Date(Date.now() - (60 - i * 10) * 60_000).toISOString(), photo, path: photoKey(photo), place: DEMO_PLACES[i][0] };
  });
}

export function createGroupDemoService(service: GroupService): GroupService {
  const hidden = new Set<string>();
  // Hearts on the demo members' drawn photos stay here (the server has no such photos).
  const demoHearts = new Set<string>();
  // The demo photos' comments and the demo 대화's messages, in memory only
  // (userId null = mine). Seeded with a little talk about the first photos.
  type Said = { id: string; userId: string | null; body: string; at: string; replyTo?: FeedRef; deleted?: boolean };
  const demoComments = new Map<string, Said[]>();
  // A little from the days before too, so the 대화 has more than one day to jump between.
  // My doodles on the demo photos, in memory only.
  const demoDecor = new Map<string, { decor: DayDecor; ink?: string }>();
  const demoMessages: Said[] = [
    { id: 'demo-m-old-a', userId: DEMO_IDS[1], body: '이번 주말에 뭐 해?', at: new Date(Date.now() - 3 * 86_400_000).toISOString() },
    { id: 'demo-m-old-b', userId: DEMO_IDS[0], body: '광화문 갈 거야', at: new Date(Date.now() - 3 * 86_400_000 + 5 * 60_000).toISOString() },
    { id: 'demo-m-old-c', userId: DEMO_IDS[1], body: '내일 사진 꼭 보내 줘', at: new Date(Date.now() - 86_400_000).toISOString() },
  ];
  const feedPhotos = demoFeedPhotos();
  const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
  if (feedPhotos[0].path) {
    demoComments.set(feedPhotos[0].path, [
      { id: 'demo-c-a', userId: DEMO_IDS[1], body: '어디가?', at: ago(40) },
      { id: 'demo-c-b', userId: DEMO_IDS[0], body: '여행!', at: ago(35) },
    ]);
  }
  const nameOf = (userId: string | null) => (userId === null ? getDisplayName() : `더미 유저 ${DEMO_IDS.indexOf(userId) + 1}`);
  let target: { id: string; day: string } | null = null;
  // Who listens to the demo's lines (`group:<id>`, `photo:demo/…`): the demo has no server to send notes.
  const listeners = new Map<string, Set<(event: LiveEvent) => void>>();
  const tell = (name: string, note: LiveNote) => listeners.get(name)?.forEach((l) => l(note));
  let replies = 0;
  const replyLater = (userId: string, write: (said: Said) => void, names: string[], path?: string) => {
    setTimeout(() => {
      if (target && hidden.has(`${target.id}:${userId}`)) return;
      const said: Said = { id: `demo-r${replies}-${Date.now()}`, userId, body: DEMO_REPLIES[replies++ % DEMO_REPLIES.length], at: new Date().toISOString() };
      write(said);
      for (const name of names) tell(name, path ? { kind: 'comment', id: said.id, by: userId, path } : { kind: 'message', id: said.id, by: userId });
    }, DEMO_REPLY_MS);
  };
  return {
    ...service,
    watch(topic, listener) {
      const stop = service.watch(topic, listener);
      const name = 'group' in topic ? `group:${topic.group}` : 'photo' in topic && topic.photo.startsWith('demo/') ? `photo:${topic.photo}` : null;
      if (!name) return stop;
      const set = listeners.get(name) ?? new Set();
      listeners.set(name, set.add(listener));
      // A demo photo's comments live in memory: always "connected".
      if (name.startsWith('photo:')) listener({ kind: 'live', on: true });
      return () => {
        stop();
        set.delete(listener);
      };
    },
    async list(day) {
      const result = await service.list(day);
      if (result === 'error') return result;
      const g = demoTarget(result);
      // The target's day is today's, whatever day was asked (the gallery and calendar count back from it).
      if (g) target = { id: g.id, day: dateKey() };
      return withGroupDemoMembers(result, day, dateKey()).map((g) => ({ ...g, members: g.members.filter((m) => !hidden.has(`${g.id}:${m.userId}`)) }));
    },
    async photos(groupIds) {
      const result = await service.photos(groupIds);
      if (result === 'error' || !target || !groupIds.includes(target.id)) return result;
      const shown = demoGalleryPhotos(target.id, target.day).filter((p) => !hidden.has(`${p.groupId}:${p.userId}`));
      return [...result, ...shown].sort((a, b) => (a.at < b.at ? 1 : -1));
    },
    async pingDays(groupId, from, to) {
      const result = await service.pingDays(groupId, from, to);
      if (result === 'error' || !target || groupId !== target.id) return result;
      // The days the demo members walked (as withGroupDemoMembers draws them).
      const days = { ...result };
      for (let back = 0; back < 10; back++) {
        const day = daysBefore(target.day, back);
        if (day < from || day > to) continue;
        const ids = DEMO_IDS.filter((id, i) => demoWalked(i, day, target!.day) && !hidden.has(`${groupId}:${id}`) && !(days[day] ?? []).includes(id));
        if (ids.length) days[day] = [...(days[day] ?? []), ...ids];
      }
      return days;
    },
    async metDays(groupIds, days) {
      const result = await service.metDays(groupIds, days);
      if (result === 'error' || !target || !groupIds.includes(target.id)) return result;
      // Today the first one met me (the group's first real member); three days back the two of them met.
      const me = (await service.list(target.day));
      const real = me === 'error' ? null : demoTarget(me)?.members[0]?.userId;
      const demo = [
        real ? { groupId: target.id, day: target.day, users: [real, DEMO_IDS[0]] as [string, string] } : null,
        { groupId: target.id, day: daysBefore(target.day, 3), users: [DEMO_IDS[0], DEMO_IDS[1]] as [string, string] },
      ].filter((p): p is MetPair => !!p && days.includes(p.day) && p.users.every((u) => !hidden.has(`${target!.id}:${u}`)));
      return [...result, ...demo];
    },
    async heart(path, on) {
      if (!path.startsWith('demo/')) return service.heart(path, on);
      if (on) demoHearts.add(path);
      else demoHearts.delete(path);
      return true;
    },
    async hearted() {
      const result = await service.hearted();
      return result === 'error' ? [...demoHearts] : [...result, ...demoHearts];
    },
    async comments(path) {
      if (!path.startsWith('demo/')) return service.comments(path);
      return (demoComments.get(path) ?? []).map((c) => ({ id: c.id, nickname: nameOf(c.userId), body: c.body, at: c.at, mine: c.userId === null }));
    },
    async comment(path, body) {
      if (!path.startsWith('demo/')) return service.comment(path, body);
      const list = demoComments.get(path) ?? [];
      const id = `demo-c${list.length}-${Date.now()}`;
      list.push({ id, userId: null, body: body.trim().slice(0, COMMENT_MAX), at: new Date().toISOString() });
      demoComments.set(path, list);
      const names = [`photo:${path}`, ...(target ? [`group:${target.id}`] : [])];
      for (const name of names) tell(name, { kind: 'comment', id, by: 'me', path });
      replyLater(DEMO_IDS[1], (said) => list.push(said), names, path);
      return true;
    },
    async feed(groupId) {
      const result = await service.feed(groupId);
      if (!target || groupId !== target.id) return result;
      // My own lines carry my id in the real feed; here the app finds them by `mine`.
      const said = (kind: 'comment' | 'message', c: Said, photo?: (typeof feedPhotos)[number]): FeedItem => ({
        kind, id: c.id, userId: c.userId ?? 'me', at: c.at, mine: c.userId === null,
        ...(c.deleted ? { deleted: true } : { body: c.body }),
        ...(c.replyTo ? { replyTo: c.replyTo } : {}),
        ...(photo ? { path: photo.path ?? undefined, photo: photo.photo, place: photo.place } : {}),
      });
      const demo: FeedItem[] = [
        ...feedPhotos.map((p) => ({ kind: 'photo' as const, id: p.id, userId: p.userId, at: p.at, mine: false, path: p.path ?? undefined, photo: p.photo, place: p.place })),
        ...feedPhotos.flatMap((p) => (p.path ? (demoComments.get(p.path) ?? []).map((c) => said('comment', c, p)) : [])),
        ...demoMessages.map((m) => said('message', m)),
      ].filter((i) => !hidden.has(`${groupId}:${i.userId}`));
      return [...(result === 'error' ? [] : result), ...demo].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    },
    async decors(path) {
      // A day's whiteboard on a server without group_day_decor yet: this tab's memory.
      if (path.startsWith('day:')) {
        const live = await service.decors(path);
        const mine = demoDecor.get(path);
        if (live !== 'error' && !mine) return live;
        return mine ? [{ userId: 'me', decor: mine.decor, mine: true, ...(mine.ink ? { ink: mine.ink } : {}) }] : live === 'error' ? [] : live;
      }
      if (!path.startsWith('demo/')) return service.decors(path);
      const mine = demoDecor.get(path);
      return mine ? [{ userId: 'me', decor: mine.decor, mine: true, ...(mine.ink ? { ink: mine.ink } : {}) }] : [];
    },
    async decorsMany(paths) {
      const result = await service.decorsMany(paths.filter((p) => !p.startsWith('demo/')));
      const out = new Map(result === 'error' ? [] : result);
      for (const path of paths) {
        const mine = demoDecor.get(path);
        if (mine) out.set(path, [{ userId: 'me', decor: mine.decor, mine: true, ...(mine.ink ? { ink: mine.ink } : {}) }]);
      }
      return out;
    },
    async setDecor(path, decor, ink) {
      if (path.startsWith('day:')) {
        if (await service.setDecor(path, decor, ink)) {
          demoDecor.delete(path);
          return true;
        }
        demoDecor.set(path, { decor, ink });
        return true;
      }
      if (!path.startsWith('demo/')) return service.setDecor(path, decor, ink);
      demoDecor.set(path, { decor, ink });
      return true;
    },
    async sendMessage(groupId, body, replyTo) {
      if (!target || groupId !== target.id) return service.sendMessage(groupId, body, replyTo);
      const id = `demo-m${demoMessages.length}-${Date.now()}`;
      demoMessages.push({ id, userId: null, body: body.trim().slice(0, COMMENT_MAX), at: new Date().toISOString(), ...(replyTo ? { replyTo } : {}) });
      tell(`group:${groupId}`, { kind: 'message', id, by: 'me' });
      replyLater(DEMO_IDS[0], (said) => demoMessages.push(said), [`group:${groupId}`]);
      return true;
    },
    async deleteLine(groupId, line) {
      if (!target || groupId !== target.id || !line.id.startsWith('demo-')) return service.deleteLine(groupId, line);
      if (line.kind === 'message') {
        const said = demoMessages.find((m) => m.id === line.id && m.userId === null);
        if (said) said.deleted = true;
        return !!said;
      }
      if (line.kind === 'comment' && line.path) {
        const list = demoComments.get(line.path) ?? [];
        const at = list.findIndex((c) => c.id === line.id && c.userId === null);
        if (at >= 0) list.splice(at, 1);
        return at >= 0;
      }
      return false;
    },
    async kick(id, userId) {
      if (!DEMO_IDS.includes(userId)) return service.kick(id, userId);
      hidden.add(`${id}:${userId}`);
      return true;
    },
  };
}
