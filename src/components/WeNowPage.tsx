import { TileSkeleton } from './Skeleton';
import { Plus, Store, UserRound, Users } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import type { PinIcon, PinTint } from '../types/pin';
import { effectiveCover, groupPingCount, memberColor, moveId, tilePaths, type Group, type GroupMember } from '../domain/groups';
import { PRESS } from '../domain/dayPings';
import { edgeKey, pingKey, pingsLandedMs, type DayPing } from '../domain/dayPings';
import { dateKey } from '../domain/diary';
import { loadDays, saveDays, type DayStore } from '../services/dayRepository';
import { onPulled } from '../services/syncBus';
import ConfirmDialog from './ConfirmDialog';
import AppLinksSection from './AppLinksSection';
import DayPattern from './DayPattern';
import DayPings from './DayPings';
import DecorLayer from './DecorLayer';
import { DEFAULT_PEN, EMPTY_DECOR, dayPatternAccent, dayTintClass } from '../domain/decor';
import { removePing } from '../services/pingRepository';
import { ProfileAvatar } from './ProfileSheet';
import type { GroupsStatus } from '../hooks/useGroups';
import { createPortal } from 'react-dom';
import { lazyScreen } from '../lib/lazyScreen';

const stopTouch = (e: { stopPropagation(): void }) => e.stopPropagation();

// The sticker shop is not part of the first screen: fetched when idle or on its first open.
const MyStickerBox = lazyScreen(() => import('./MyStickerBox'));

/** A member's round profile photo in their colour's ring (the default picture without one). */
export function MemberFace({ member, size }: { member: GroupMember; size: number }) {
  return (
    <span className={`member-face ${member.photo ? '' : 'member-face--default'}`} style={{ '--member': memberColor(member.color), width: size, height: size } as CSSProperties}>
      {member.photo ? <img src={member.photo} alt="" /> : <UserRound size={Math.round(size * 0.6)} aria-hidden />}
    </span>
  );
}

const TILE = 100;

/**
 * The tile's background: one of seven cafe·dessert patterns (`Group.cover`,
 * 2026-11-15 — 물결·사선·스트라이프·체크무늬·허니콤·하트 라떼아트), or the
 * group's own photo (`photo`, picked from the gallery) over them. Each shape
 * is fixed; only its two tones (`group-cover__area`/`__other`) follow the
 * app theme (말차·바나나·초코·딸기).
 */
export function GroupCover({ cover, photo }: { cover: number; photo?: string | null }) {
  if (photo) return <image href={photo} x="0" y="0" width="100" height="100" preserveAspectRatio="xMidYMid slice" />;
  switch (cover) {
    // 물결 두 줄.
    case 1:
      return (
        <>
          <path className="group-cover__area" d="M-5 48 Q25 62 50 50 T105 46 V105 H-5Z" />
          <path className="group-cover__other" d="M-5 66 Q30 80 55 68 T105 64 V105 H-5Z" />
        </>
      );
    // 사선 두 겹.
    case 2:
      return (
        <>
          <path className="group-cover__other" d="M-5 40 L40 -5 H70 L-5 70Z" />
          <path className="group-cover__area" d="M30 105 L105 30 V60 L60 105Z" />
        </>
      );
    // 스트라이프 빨대: 45도로 지나는 다섯 줄.
    case 3:
      return (
        <g transform="rotate(45 50 50)">
          <rect className="group-cover__area" x="-25" y="-4" width="150" height="14" />
          <rect className="group-cover__other" x="-25" y="20" width="150" height="14" />
          <rect className="group-cover__area" x="-25" y="44" width="150" height="14" />
          <rect className="group-cover__other" x="-25" y="68" width="150" height="14" />
          <rect className="group-cover__area" x="-25" y="92" width="150" height="14" />
        </g>
      );
    // 체크무늬 쿠키: 4×4 체스판.
    case 4:
      return (
        <>
          {[0, 25, 50, 75].map((y, row) =>
            [0, 25, 50, 75].map((x, col) => (
              <rect key={`${row}-${col}`} className={(row + col) % 2 ? 'group-cover__other' : 'group-cover__area'} x={x} y={y} width="25" height="25" />
            )),
          )}
        </>
      );
    // 허니콤 패턴: 육각형 세 칸.
    case 5:
      return (
        <>
          <path className="group-cover__area" d="M32 12 L51 23 L51 45 L32 56 L13 45 L13 23Z" />
          <path className="group-cover__other" d="M68 12 L87 23 L87 45 L68 56 L49 45 L49 23Z" />
          <path className="group-cover__area" d="M50 46 L69 57 L69 79 L50 90 L31 79 L31 57Z" />
        </>
      );
    // 하트 라떼아트.
    case 6:
      return (
        <>
          <circle className="group-cover__area" cx="50" cy="50" r="46" />
          <path className="group-cover__other" d="M50 70 C22 56 14 34 34 30 C44 28 50 35 50 39 C50 35 56 28 66 30 C86 34 78 56 50 70Z" />
        </>
      );
    // 기본 물결.
    default:
      return (
        <>
          <path className="group-cover__other" d="M-5 30 Q30 20 50 40 T105 35 V-5 H-5Z" />
          <path className="group-cover__area" d="M-5 70 Q40 55 60 80 T105 75 V105 H-5Z" />
        </>
      );
  }
}

function GroupTile({ group, fresh, lifted, onOpen, onPress }: { group: Group; fresh: number; lifted: boolean; onOpen: () => void; onPress(e: ReactPointerEvent<HTMLElement>): void }) {
  const paths = tilePaths(group, TILE);
  const pings = groupPingCount(group);
  const shown = group.members.slice(0, 3);
  const more = group.members.length - shown.length;
  const myCover = effectiveCover(group);
  return (
    <button
      className={`group-tile ${lifted ? 'is-lifted' : ''}`}
      data-group-id={group.id}
      onClick={onOpen}
      onPointerDown={onPress}
      onContextMenu={(e) => e.preventDefault()}
      aria-label={`${group.name}, ${group.members.length}명, 오늘 핑 ${pings}${fresh ? `, 새 핑 ${fresh}` : ''}`}>
      {/* The square cover's middle 10:9 (CSS aspect-ratio): the pings keep a
          16% margin, so the cropped top and bottom 5% never cut one. */}
      <svg
        className={`group-tile__map ${myCover.tintClass}`}
        viewBox={`0 ${TILE * 0.05} ${TILE} ${TILE * 0.9}`}
        preserveAspectRatio="xMidYMid slice"
        aria-hidden>
        <GroupCover cover={myCover.cover} photo={myCover.photo} />
        {paths.map((p, i) => (
          <g key={i} style={{ '--member': p.color } as CSSProperties}>
            {p.points.length > 1 && <polyline className="group-tile__line" points={p.points.map((q) => q.join(',')).join(' ')} />}
            {p.points.map(([x, y], k) => (
              <circle key={k} className="group-tile__dot" cx={x} cy={y} r={k === p.points.length - 1 ? 5 : 3.5} />
            ))}
          </g>
        ))}
      </svg>
      <span className="group-tile__body">
        <span className="group-tile__name">{group.name}</span>
        <span className="group-tile__meta">
          <span className="group-tile__faces">
            {shown.map((m) => (
              <MemberFace key={m.userId} member={m} size={22} />
            ))}
            {more > 0 && <span className="group-tile__more">+{more}</span>}
          </span>
          {/* Others' pings since I last opened the group; gone once I look. */}
          {fresh > 0 && (
            <span className="group-tile__new" aria-hidden>
              {fresh > 99 ? '99+' : fresh}
            </span>
          )}
        </span>
      </span>
    </button>
  );
}

/** Held this long, a group's tile lifts to be dragged to another place in the grid. */
const LIFT_MS = 450;
/** How long the other tiles take to make room, and the dropped one to settle into its place. */
const SHUFFLE_MS = 180;

/**
 * The groups' tiles dragged into another order: a long press lifts one (a
 * move before then is a scroll, a quick release a tap), it follows the
 * finger, and over another tile it takes that one's place while the others
 * slide aside; let go, it settles in and `onReorder` gets the new order.
 * The pointer is followed on the window: the tile moves in the DOM as the
 * order changes, which would drop a capture on it.
 */
function useTileDrag(ids: readonly string[], onReorder: (ids: string[]) => void) {
  const grid = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<string[] | null>(null);
  const [lifted, setLifted] = useState<string | null>(null);
  const drag = useRef<{ id: string; grabX: number; grabY: number; x: number; y: number } | null>(null);
  /** Where each tile stood before the last reorder (for the others to slide from), and the dropped tile's last offset. */
  const before = useRef<Map<string, { left: number; top: number }> | null>(null);
  const settle = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const swallow = useRef(false);
  const shown = draft ?? ids;

  const tileOf = (id: string) => grid.current?.querySelector<HTMLElement>(`[data-group-id="${CSS.escape(id)}"]`) ?? null;
  const place = () => {
    const d = drag.current;
    const box = grid.current?.getBoundingClientRect();
    const el = d && tileOf(d.id);
    if (!d || !box || !el) return;
    el.style.translate = `${d.x - box.left - d.grabX - el.offsetLeft}px ${d.y - box.top - d.grabY - el.offsetTop}px`;
  };
  const offsets = () => {
    const map = new Map<string, { left: number; top: number }>();
    grid.current?.querySelectorAll<HTMLElement>('[data-group-id]').forEach((el) => map.set(el.dataset.groupId!, { left: el.offsetLeft, top: el.offsetTop }));
    return map;
  };

  // After a reorder: the others slide from where they stood; the lifted one stays under the finger.
  useLayoutEffect(() => {
    const was = before.current;
    before.current = null;
    if (was) {
      for (const [id, now] of offsets()) {
        const old = was.get(id);
        if (!old || id === drag.current?.id || (old.left === now.left && old.top === now.top)) continue;
        tileOf(id)?.animate([{ translate: `${old.left - now.left}px ${old.top - now.top}px` }, { translate: '0px 0px' }], { duration: SHUFFLE_MS, easing: 'ease-out' });
      }
    }
    place();
    const s = settle.current;
    if (s && !lifted) {
      settle.current = null;
      tileOf(s.id)?.animate([{ translate: `${s.dx}px ${s.dy}px` }, { translate: '0px 0px' }], { duration: SHUFFLE_MS, easing: 'ease-out' });
    }
  });

  const onPress = (id: string) => (e: ReactPointerEvent<HTMLElement>) => {
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const start = { x: e.clientX, y: e.clientY };
    const tile = e.currentTarget;
    let order: string[] = [...ids];
    const lift = () => {
      const r = tile.getBoundingClientRect();
      drag.current = { id, grabX: start.x - r.left, grabY: start.y - r.top, x: start.x, y: start.y };
      setDraft(order);
      setLifted(id);
      navigator.vibrate?.(10);
    };
    const timer = window.setTimeout(lift, LIFT_MS);
    // Lifted, the page doesn't scroll under the finger.
    const noScroll = (t: TouchEvent) => drag.current && t.cancelable && t.preventDefault();
    const move = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return;
      const d = drag.current;
      if (!d) {
        if (Math.hypot(m.clientX - start.x, m.clientY - start.y) > PRESS.slopPx) end();
        return;
      }
      d.x = m.clientX;
      d.y = m.clientY;
      // Over another tile: the lifted one takes its place.
      const box = grid.current?.getBoundingClientRect();
      if (box) {
        const over = order.findIndex((other) => {
          const el = other !== id && tileOf(other);
          if (!el) return false;
          const left = box.left + el.offsetLeft;
          const top = box.top + el.offsetTop;
          return d.x >= left && d.x <= left + el.offsetWidth && d.y >= top && d.y <= top + el.offsetHeight;
        });
        if (over >= 0) {
          before.current = offsets();
          order = moveId(order, id, over);
          setDraft(order);
          return;
        }
      }
      place();
    };
    const end = () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      document.removeEventListener('touchmove', noScroll);
    };
    const up = (u: PointerEvent) => {
      if (u.pointerId !== e.pointerId) return;
      end();
      const d = drag.current;
      if (!d) return;
      drag.current = null;
      // A lift, moved or not, is never also a tap that opens the group.
      swallow.current = true;
      window.setTimeout(() => (swallow.current = false), 0);
      const el = tileOf(id);
      if (el) {
        const [dx, dy] = el.style.translate.split(' ').map((v) => parseFloat(v) || 0);
        settle.current = { id, dx, dy: dy ?? 0 };
        el.style.translate = '';
      }
      setLifted(null);
      setDraft(null);
      if (order.join() !== ids.join()) onReorder(order);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    document.addEventListener('touchmove', noScroll, { passive: false });
  };
  const onClickCapture = (e: React.MouseEvent) => {
    if (!swallow.current) return;
    swallow.current = false;
    e.stopPropagation();
    e.preventDefault();
  };
  return { grid, shown, lifted, onPress, onClickCapture };
}

/**
 * The TODAY tile over the groups (test build, 2026-10-19): a full-width card,
 * about half the screen, with today's real pings on it — the same drawing as
 * TODAY, and tapping a ping or a line changes its shape or style there and
 * then (saved to the day, as on TODAY); a tapped ping's ✕ takes it out of the day. Not a group: a tap anywhere else on
 * the card opens TODAY itself, full screen.
 */
function TodayTile({ pings, pinLookOf, onOpen }: { pings: DayPing[]; pinLookOf: (ping: DayPing) => { icon: PinIcon; color: PinTint }; onOpen: () => void }) {
  const today = dateKey();
  const [days, setDays] = useState<DayStore>(loadDays);
  // A change goes onto what's stored right now, not this card's copy: another
  // phone's decorations may have come in since it was read.
  const change = (next: (d: DayStore) => DayStore) => {
    const after = next(loadDays());
    saveDays(after);
    setDays(after);
  };
  // …and when they do, the card shows them.
  useEffect(
    () =>
      onPulled((changed) => {
        if (changed.has('days')) setDays(loadDays());
      }),
    [],
  );
  const decor = days.decor[today] ?? EMPTY_DECOR;
  const theme = decor.theme ?? 'default';
  // A press on a ping, a line or an open picker (its backdrop too) is the drawing's, not the card's.
  const own = useRef(false);
  // A ping's ✕ (or one dragged off and let go) asks first, as on TODAY.
  const [deleting, setDeleting] = useState<DayPing | null>(null);
  return (
    <>
      {/* Dressed as TODAY is: the day's theme tint on its land and pings (.day-tint), its
          background pattern, and its stickers, ink and text over the drawing. */}
      <div
        className={`today-tile ${dayTintClass(theme)}`}
        role="button"
        tabIndex={0}
        aria-label={`TODAY 열기, 오늘 핑 ${pings.length}`}
        onPointerDownCapture={(e) => {
          own.current = !!(e.target as Element).closest('.ping, .pings__hitline, .ping-picker, .ping-picker__backdrop, .ping__delete');
        }}
        onClick={() => {
          if (own.current) return void (own.current = false);
          onOpen();
        }}
        onKeyDown={(e) => {
          if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            onOpen();
          }
        }}
      >
        <div className="today-tile__ground" aria-hidden>
          <DayPattern pattern={decor.pattern ?? 'none'} accent={dayPatternAccent(theme)} />
        </div>
        <span className="today-tile__title" aria-hidden>
          TODAY
        </span>
        <div className="today-tile__pings">
          <DayPings
            pings={pings}
            shapeOf={(ping) => days.shapes[pingKey(today, ping)] ?? 'pin'}
            onShape={(ping, shape) => change((d) => ({ ...d, shapes: { ...d.shapes, [pingKey(today, ping)]: shape } }))}
            edgeStyleOf={(from, to) => days.edges[edgeKey(today, from, to)] ?? 'solid'}
            onEdgeStyle={(from, to, style) => change((d) => ({ ...d, edges: { ...d.edges, [edgeKey(today, from, to)]: style } }))}
            pinLookOf={pinLookOf}
            onDelete={(ping) => ping.id && setDeleting(ping)}
            draggable={false}
            pressable={() => true}
            showNames={!decor.hideNames}
            showTimes={!decor.hideTimes}
          >
            {/* Read-only here (no tool out): changed on TODAY itself. Settles in once the pins have landed, as on TODAY. */}
            <DecorLayer decor={decor} tool={null} pen={DEFAULT_PEN} onChange={() => {}} enterDelayMs={pingsLandedMs(pings.length)} />
          </DayPings>
        </div>
      </div>
      {/* Beside the card, not in it: the dialog's clicks mustn't reach the card and open TODAY. */}
      {deleting?.id && (
        <ConfirmDialog
          label="장소 삭제"
          message={`'${deleting.name}' 장소를 삭제합니다.`}
          detail="삭제한 장소는 복구할 수 없어요."
          onConfirm={() => deleting.id && removePing(deleting.id)}
          onClose={() => setDeleting(null)}
        />
      )}
    </>
  );
}

interface WeNowPageProps {
  status: GroupsStatus;
  /** My pings today, for the TODAY tile. */
  todayPings: DayPing[];
  /** A ping's own pin icon and colour (its 투명 look). */
  pinLookOf(ping: DayPing): { icon: PinIcon; color: PinTint };
  onToday(): void;
  groups: Group[];
  /** The 새 핑 badge: members' pings since I last opened that group. */
  newPings(group: Group): number;
  /** My profile photo, for the profile button top right (as on the map). */
  photo: string | null;
  onProfile(): void;
  onOpen(id: string): void;
  /** The groups dragged into a new order (their ids). */
  onReorder(ids: string[]): void;
  onCreate(): void;
  /** 카카오로 로그인 (only shown when We Now needs a login, VITE_GROUPS_NEED_LOGIN). */
  onSignIn(): void;
  onRetry(): void;
}

/**
 * We Now's first screen: my groups as a two-column grid of tiles, each with
 * a little map of its members' pings today (what opening it shows), and a +
 * tile for a new one. A long press on a group's tile lifts it to drag into
 * another place (`useTileDrag`; TODAY and + stay where they are). Signed out it asks for a Kakao login — reached only
 * when VITE_GROUPS_NEED_LOGIN is on; otherwise App signs in as a guest first.
 */
export default function WeNowPage({ status, todayPings, pinLookOf, onToday, groups, newPings, photo, onProfile, onOpen, onReorder, onCreate, onSignIn, onRetry }: WeNowPageProps) {
  // The sticker shop, opened from the 상점 button under the profile.
  const [shopOpen, setShopOpen] = useState(false);
  const tiles = useTileDrag(
    groups.map((g) => g.id),
    onReorder,
  );
  const empty = (title: string, body: string, action?: { label: string; run: () => void }) => (
    <div className="we-now__empty">
      <span className="we-now__badge" aria-hidden>
        <Users size={30} strokeWidth={2} />
      </span>
      <h3>{title}</h3>
      <p>{body}</p>
      {action && (
        <button className="we-now__cta" onClick={action.run}>
          {action.label}
        </button>
      )}
    </div>
  );

  let content;
  if (status === 'unavailable') content = empty('그룹을 쓸 수 없어요', '이 앱에는 서버 연결이 없어서\n그룹 기능이 꺼져 있어요.');
  else if (status === 'signed-out')
    content = empty('함께 보는 오늘', '로그인하면 그룹을 만들고\n친구들의 오늘 핑을 한 지도에서 볼 수 있어요.', { label: '카카오로 로그인', run: onSignIn });
  // The first read (nothing kept on this phone yet): the grid's tiles in outline, filled once it's in.
  else if (status === 'loading' && groups.length === 0)
    content = (
      <div className="we-now__grid" role="status" aria-label="그룹을 불러오는 중">
        <TileSkeleton count={2} />
      </div>
    );
  else if (status === 'error' && groups.length === 0)
    content = empty('그룹을 불러오지 못했어요', '잠시 뒤에 다시 시도해 주세요.', { label: '다시 시도', run: onRetry });
  // No groups yet: the same grid, with only its + tile.
  else
    content = (
      <div ref={tiles.grid} className="we-now__grid" onClickCapture={tiles.onClickCapture}>
        {tiles.shown.map((id) => {
          const g = groups.find((x) => x.id === id);
          return g && <GroupTile key={g.id} group={g} fresh={newPings(g)} lifted={tiles.lifted === g.id} onOpen={() => onOpen(g.id)} onPress={tiles.onPress(g.id)} />;
        })}
        <button className="group-tile group-tile--new" onClick={onCreate}>
          <span className="group-tile__plus" aria-hidden>
            <Plus size={26} strokeWidth={2.4} />
          </span>
          새 그룹
        </button>
      </div>
    );

  return (
    <>
      <button className="corner-btn corner-btn--profile" aria-label="프로필" onClick={onProfile}>
        <ProfileAvatar photo={photo} size={52} />
      </button>
      {/* Straight into the sticker shop, under the profile. */}
      <button className="corner-btn corner-btn--shop" aria-label="스티커 상점" onClick={() => setShopOpen(true)}>
        <Store size={24} strokeWidth={2.1} aria-hidden />
      </button>
      {/* On body: the page is its own stacking layer, under the bottom bar. Its
          touches stop here — React would still hand them up to the page's swipe. */}
      {shopOpen &&
        createPortal(
          <div className="we-now__shop" onTouchStart={stopTouch} onTouchMove={stopTouch} onTouchEnd={stopTouch} onTouchCancel={stopTouch}>
            <MyStickerBox startView="home" onClose={() => setShopOpen(false)} />
          </div>,
          document.body,
        )}
      <div className="we-now">
        <div className="we-now__today">
          <TodayTile pings={todayPings} pinLookOf={pinLookOf} onOpen={onToday} />
        </div>
        <AppLinksSection compact />
        {content}
      </div>
    </>
  );
}
