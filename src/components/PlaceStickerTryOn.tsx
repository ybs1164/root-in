import { useEffect, useMemo, useRef, useState } from 'react';
import { dayMap } from '../domain/miniMap';
import type { PlaceKind } from '../domain/placeKinds';
import { useTerrain } from '../hooks/useTerrain';
import { createNearbyPlaceElement } from '../map/courseMap';
import FittedSticker from './FittedSticker';
import MiniMap from './MiniMap';

/**
 * Spots in one neighbourhood (서촌·경복궁·삼청동, lon/lat), far enough apart
 * that two pings never touch: each new ping stands on one of them at random.
 * The land under all of them is drawn once, so it never changes.
 */
const TRY_SPOTS: [number, number][] = [
  [126.9685, 37.583], // 서촌 골목
  [126.9702, 37.5795], // 통인시장
  [126.9712, 37.5758], // 경복궁역
  [126.9769, 37.572], // 광화문
  [126.9772, 37.5785], // 경복궁
  [126.983, 37.587], // 삼청동
  [126.9845, 37.5795], // 북촌
  [126.9822, 37.5742], // 안국
  [126.9745, 37.5862], // 청와대 앞
  [126.9878, 37.5718], // 인사동
];
/** Not real places: a ping gets one of these, at random, when it is picked. */
const TRY_NAMES = ['맛집', '최고의 장소', '포토스팟', '단골 카페', '산책 코스', '숨은 명소', '데이트 장소', '야경 맛집', '아지트', '인생샷 스팟'];
/** At most this many pings; one more drops the oldest. */
const MAX_PINGS = 3;
/** The land sits small in its square: shown this much bigger, so the pings stand apart. */
const WALK_ZOOM = 1.1;

interface Ping {
  /** Keeps the ping's marker, so only a new one drops in. */
  key: number;
  kind: PlaceKind;
  /** Stays with the ping. */
  name: string;
  /** Which of TRY_SPOTS it stands on. */
  spot: number;
}

const pickFrom = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];
/** How far apart (share of the map's side) a new ping stands from the others, when a spot that far is left. */
const MIN_APART = 0.16;
/**
 * A spot none of the pings shown stands on, at random — one well clear of
 * them if there is one (`at`: where each spot is drawn, once the map is in).
 */
const freshSpot = (taken: readonly Ping[], at: readonly { x: number; y: number }[] = []) => {
  const free = TRY_SPOTS.map((_, i) => i).filter((i) => !taken.some((p) => p.spot === i));
  const clear = free.filter((i) => at[i] && taken.every((p) => !at[p.spot] || Math.hypot(at[i].x - at[p.spot].x, at[i].y - at[p.spot].y) >= MIN_APART));
  return pickFrom(clear.length ? clear : free);
};

/** A name none of the pings shown has yet. */
const freshName = (taken: readonly Ping[]) => {
  return pickFrom(TRY_NAMES.filter((n) => !taken.some((p) => p.name === n)));
};

/** One ping, drawn by the map's own marker so the look is the real one. */
function TryPing({ kind, name, x, y }: { kind: PlaceKind; name: string; x: number; y: number }) {
  const spot = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    const host = spot.current;
    if (!host) return;
    const marker = createNearbyPlaceElement({ id: `shop-try-${kind}`, name, center: [0, 0], kind });
    marker.tabIndex = -1;
    host.replaceChildren(marker);
  }, [kind, name]);
  return <span ref={spot} className="shop-try__place" style={{ left: `${x * 100}%`, top: `${y * 100}%` }} aria-hidden />;
}

/**
 * A place sticker set's try-on in the shop, like a pack's 지도에 붙여 보기:
 * a small map of 서촌 and around, the stickers picked below as its pings —
 * each on a spot and under a made-up name, both at random — joined in the
 * order picked. Up to three; a fourth drops the oldest and the
 * new one joins the end. Picking a ping's sticker again takes it off.
 * Nothing is kept: it is only a look.
 */
export default function PlaceStickerTryOn({ kinds, cover }: { kinds: readonly PlaceKind[]; cover: PlaceKind }) {
  const next = useRef(1);
  const [pings, setPings] = useState<Ping[]>(() => [{ key: 0, kind: cover, name: freshName([]), spot: freshSpot([]) }]);
  const centers = TRY_SPOTS;
  const { shapes: terrain, ready } = useTerrain(centers, true);
  const day = useMemo(() => dayMap(terrain, centers), [terrain, centers]);

  const pick = (kind: PlaceKind) =>
    setPings((now) =>
      now.some((p) => p.kind === kind)
        ? now.filter((p) => p.kind !== kind)
        : [...now, { key: next.current++, kind, name: freshName(now), spot: freshSpot(now.slice(-(MAX_PINGS - 1)), day.points) }].slice(-MAX_PINGS),
    );

  const points = pings.map((p) => day.points[p.spot]);
  // The walk is shown bigger (WALK_ZOOM): moved so the middle of all the spots sits in the middle.
  const mid = day.points.length
    ? { x: day.points.reduce((t, p) => t + p.x, 0) / day.points.length, y: day.points.reduce((t, p) => t + p.y, 0) / day.points.length }
    : { x: 0.5, y: 0.5 };
  const walkStyle = { scale: String(WALK_ZOOM), translate: `${(0.5 - mid.x) * WALK_ZOOM * 100}% ${(0.5 - mid.y) * WALK_ZOOM * 100}%` };
  return (
    <>
      <section className="shop-try">
        <div className="shop-section">
          <h3>지도에서 보기</h3>
        </div>
        <div className="shop-try__map shop-try__map--place">
          {ready && day.points.length ? (
            <div className="group-day-map shop-try__walk" style={walkStyle}>
              <MiniMap parts={day.parts} />
              <svg className="group-day-map__marks" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden>
                {points.length > 1 && (
                  <polyline points={points.map((p) => `${p.x},${p.y}`).join(' ')} vectorEffect="non-scaling-stroke" style={{ color: 'var(--day-ping, var(--accent))' }} />
                )}
              </svg>
              {pings.map((p, i) => (
                <TryPing key={p.key} kind={p.kind} name={p.name} x={points[i].x} y={points[i].y} />
              ))}
            </div>
          ) : (
            <div className="group-day-map" aria-hidden />
          )}
          {!pings.length && <p className="shop-try__hint">아래에서 스티커를 골라 보세요</p>}
        </div>
      </section>
      <div className="shop-sheet__kinds" aria-label="장소 스티커">
        {kinds.map((k) => {
          const at = pings.findIndex((p) => p.kind === k);
          return (
            <button key={k} type="button" aria-pressed={at >= 0} className={`shop-place__face ${at >= 0 ? 'is-on' : ''}`} onClick={() => pick(k)}>
              <FittedSticker kind={k} />
              {at >= 0 && <span className="shop-place__order">{at + 1}</span>}
            </button>
          );
        })}
      </div>
    </>
  );
}
