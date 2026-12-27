import { CalendarCheck, Check, ChevronDown, ChevronLeft, Minus, PenLine, Plus, Search } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { dateKey } from '../domain/diary';
import { galleryDayLabel } from '../domain/gallery';
import { effectiveCover, type Group } from '../domain/groups';
import {
  clock,
  DAY_END,
  gapAt,
  gapMiddle,
  isPlaced,
  sameStop,
  spanLabel,
  typedPlace,
  uploadDays,
  uploadGaps,
  uploadStops,
  type UploadGap,
} from '../domain/photoUpload';
import { isExcluded, type ExcludedPlace } from '../domain/privacy';
import type { GroupsStatus } from '../hooks/useGroups';
import { usePlaceSearch } from '../hooks/usePlaceSearch';
import type { PhotoUploadState, UploadShot } from '../hooks/usePhotoUpload';
import { useBackdropTap } from '../hooks/useBackdropTap';
import { useSwipeBack } from '../hooks/useSwipeBack';
import { showModalQuietly } from '../lib/dialog';
import { springBack } from '../lib/swipeSlide';
import type { PlaceSearchService } from '../services/placeSearch/placeSearchService';
import type { PlaceRef } from '../types/course';
import ConfirmDialog from './ConfirmDialog';
import PlaceSticker from './PlaceSticker';
import { GroupCover } from './WeNowPage';

interface PhotoUploadScreenProps {
  upload: PhotoUploadState;
  groups: Group[];
  status: GroupsStatus;
  /** 장소 전송's default groups (settings): picked to start with, like the group it was opened from. */
  defaultGroupIds?: readonly string[];
  excluded: ExcludedPlace[];
  searchService: PlaceSearchService | null;
}

/** What the time-and-place sheet is open on. */
interface Editing {
  /** One photo, or every photo of a stop when only its place changes. */
  ids: string[];
  scope: 'photo' | 'place';
  /** It was on a day already: 저장, not 넣기, and it can be taken out. */
  placed: boolean;
  day: string;
  minutes: number;
  /** What the time slider runs between. */
  gap: UploadGap;
  place: PlaceRef | null;
}

/** The last minute of `day` that has been. */
const latestOf = (day: string) => {
  const now = new Date();
  return day === dateKey(now) ? now.getHours() * 60 + now.getMinutes() : DAY_END;
};

/**
 * 사진 추가, over the whole screen: the photos being read, then a day-by-day
 * look at where they go. The ones with no time or place wait in the sheet at
 * the bottom (남은 사진) — tap or drag one and the gaps between the places
 * open up to take it. 이대로 추가하기 asks which groups get them too.
 */
export default function PhotoUploadScreen({ upload, groups, status, defaultGroupIds = [], excluded, searchService }: PhotoUploadScreenProps) {
  const { step, photos } = upload;
  const [held, setHeld] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  /** Set last: it pops in. */
  const [fresh, setFresh] = useState<string | null>(null);
  const [askingLeft, setAskingLeft] = useState(false);
  const [sending, setSending] = useState(false);
  const scroller = useRef<HTMLDivElement | null>(null);
  const root = useRef<HTMLElement | null>(null);
  const swipe = useSwipeBack(upload.askLeave, true, {
    commit: (el, from) => {
      springBack(el, from);
      upload.askLeave();
    },
  });
  useEffect(() => {
    root.current?.focus({ preventScroll: true });
  }, []);

  const today = dateKey();
  const left = photos.filter((p) => !isPlaced(p));
  const placedCount = photos.length - left.length;
  const days = uploadDays(photos);
  const shot = (id: string) => photos.find((p) => p.id === id);

  const edit = (photo: UploadShot, gap?: UploadGap) => {
    const day = gap?.day ?? photo.day ?? today;
    const known = photo.minutes !== null && (!gap || (photo.day === day && photo.minutes >= gap.lo && photo.minutes <= gap.hi + 1));
    const inside = gap ?? (known ? gapAt(photos, day, photo.minutes as number, latestOf(day), photo.id) : { day, lo: 0, hi: latestOf(day), prev: null, next: null });
    setHeld(null);
    setEditing({
      ids: [photo.id],
      scope: 'photo',
      placed: isPlaced(photo),
      day,
      minutes: known ? (photo.minutes as number) : gap ? gapMiddle(gap) : Math.min(12 * 60, inside.hi),
      gap: inside,
      place: photo.place,
    });
  };
  /** On a place already there: in at once — at its own time if it has one, else right after that place's last photo. */
  const putInto = (id: string, day: string, last: UploadShot, place: PlaceRef) => {
    const photo = shot(id);
    if (!photo) return;
    const own = photo.day !== null && photo.minutes !== null;
    upload.change([id], own ? { place } : { day, minutes: Math.min(DAY_END + 0.98, (last.minutes ?? 0) + 1 / 60), place });
    setHeld(null);
    setFresh(id);
  };
  const tapLeft = (photo: UploadShot) => {
    // With its time known, or nowhere to put it yet, straight to the sheet.
    if (photo.minutes !== null || !days.length) return edit(photo);
    setHeld((now) => (now === photo.id ? null : photo.id));
  };

  const drag = useDragOut(scroller, setHeld, (id, target) => {
    const photo = shot(id);
    const { day, gap, stop } = target.dataset;
    if (!photo || !day) return;
    if (gap) return edit(photo, uploadGaps(photos, day, latestOf(day))[Number(gap)]);
    const into = uploadStops(photos, day)[Number(stop)];
    if (into) putInto(id, day, into.photos[into.photos.length - 1], into.place);
  });

  const slot = (day: string, gap: UploadGap, i: number) =>
    held && (
      <button type="button" className="upload__slot" data-drop data-day={day} data-gap={i} onClick={() => shot(held) && edit(shot(held) as UploadShot, gap)}>
        <Plus size={18} strokeWidth={2.4} aria-hidden />
        <span>{gap.prev && gap.next ? '이 사이에 넣기' : gap.next ? '이보다 먼저' : '이 다음에'}</span>
        <em>{gap.prev && gap.next ? `${clock(gap.lo)}~${clock(gap.hi)}` : gap.next ? `${clock(gap.hi)} 전` : `${clock(gap.lo)} 뒤`}</em>
      </button>
    );

  return (
    <section
      ref={root}
      className="upload"
      tabIndex={-1}
      aria-label="사진 추가"
      {...swipe}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return;
        if (held) setHeld(null);
        else upload.askLeave();
      }}
    >
      <header className="upload__head">
        <button type="button" className="upload__back" aria-label="뒤로" onClick={upload.askLeave}>
          <ChevronLeft size={28} strokeWidth={2.2} />
        </button>
        {step === 'review' && <h2 className="upload__title">사진 추가</h2>}
      </header>

      {step === 'reading' ? (
        <Reading upload={upload} />
      ) : (
        <>
          <div ref={scroller} className="upload__scroll">
            <div className="upload__days">
              {upload.unopened > 0 && <p className="upload__note">{upload.unopened}장은 열 수 없는 파일이라 뺐어요.</p>}
              {!days.length && <p className="upload__none">시간과 장소를 읽은 사진이 없어요. 아래 사진을 눌러 하나씩 정해 주세요.</p>}
              {days.map((day) => {
                const stops = uploadStops(photos, day);
                const gaps = uploadGaps(photos, day, latestOf(day));
                return (
                  <section key={day} aria-label={galleryDayLabel(day, today)}>
                    <h3 className="upload__day">
                      <b>{galleryDayLabel(day, today)}</b>
                      <span>{stops.length}곳</span>
                    </h3>
                    {stops.map((stop, i) => (
                      <div key={stop.photos[0].id}>
                        <div className={`upload__gap ${i ? '' : 'is-edge'}`}>{slot(day, gaps[i], i) || (i > 0 && <span>{spanLabel(gaps[i].hi - gaps[i].lo)}</span>)}</div>
                        <div className="upload__stop">
                          <time>{clock(stop.from)}</time>
                          <div className="upload__stop-main">
                            <button
                              type="button"
                              className="upload__place"
                              aria-label={`${stop.place.name}, 장소 바꾸기`}
                              onClick={() =>
                                setEditing({
                                  ids: stop.photos.map((p) => p.id),
                                  scope: 'place',
                                  placed: true,
                                  day,
                                  minutes: stop.from,
                                  gap: { day, lo: stop.from, hi: stop.to, prev: stops[i - 1]?.place ?? null, next: stops[i + 1]?.place ?? null },
                                  place: stop.place,
                                })
                              }
                            >
                              <PlaceSticker place={stop.place} />
                              <span>{stop.place.name}</span>
                              {isExcluded(stop.place, excluded) && <small>TODAY에만</small>}
                            </button>
                            <div className="upload__photos">
                              {stop.photos.map((p) => (
                                <button key={p.id} type="button" className={`upload__photo ${fresh === p.id ? 'is-fresh' : ''}`} aria-label={`${clock(p.minutes)} 사진, 시간과 장소 바꾸기`} onClick={() => edit(p)}>
                                  <img src={p.small} alt="" draggable={false} />
                                </button>
                              ))}
                            </div>
                          </div>
                          {held && (
                            <button
                              type="button"
                              className="upload__into"
                              data-drop
                              data-day={day}
                              data-stop={i}
                              aria-label={`${stop.place.name}에 넣기`}
                              onClick={() => putInto(held, day, stop.photos[stop.photos.length - 1], stop.place)}
                            />
                          )}
                        </div>
                      </div>
                    ))}
                    <div className="upload__gap is-edge">{slot(day, gaps[stops.length], stops.length)}</div>
                  </section>
                );
              })}
            </div>
          </div>

          <div className="upload__tray">
            {left.length > 0 && (
              <>
                <h3 className="upload__tray-title" aria-live="polite">
                  {held ? (
                    '위에서 넣을 자리를 골라 주세요'
                  ) : (
                    <>
                      남은 사진 <b>{left.length}</b>
                    </>
                  )}
                </h3>
                {/* Scrolls sideways by itself; pulled up, a photo comes out of it. */}
                <div className="upload__left" data-swipe-keep>
                  {left.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={held === p.id ? 'is-held' : ''}
                      aria-pressed={held === p.id}
                      onPointerDown={(event) => drag.start(event, p)}
                      onClick={() => !drag.justDragged() && tapLeft(p)}
                    >
                      <img src={p.small} alt="" draggable={false} />
                      <small className={p.minutes === null ? 'is-missing' : ''}>{p.minutes === null ? '시간 없음' : clock(p.minutes)}</small>
                      <small className={p.place ? '' : 'is-missing'}>{p.place ? p.place.name : '장소 없음'}</small>
                    </button>
                  ))}
                </div>
              </>
            )}
            <button
              type="button"
              className="upload__go"
              disabled={!placedCount}
              onClick={() => {
                setHeld(null);
                if (left.length) setAskingLeft(true);
                else setSending(true);
              }}
            >
              이대로 추가하기
            </button>
          </div>
        </>
      )}

      {editing && (
        <EditSheet
          key={editing.ids.join()}
          start={editing}
          photos={photos}
          days={days}
          today={today}
          excluded={excluded}
          searchService={searchService}
          onSave={(patch) => {
            upload.change(editing.ids, patch);
            setFresh(editing.scope === 'photo' ? editing.ids[0] : null);
          }}
          onDrop={() => upload.drop(editing.ids[0])}
          onClose={() => setEditing(null)}
        />
      )}
      {askingLeft && (
        <ConfirmDialog
          label="남은 사진"
          message={`${left.length}장은 아직 못 정했어요`}
          detail="이 사진은 빼고 추가할까요?"
          cancelLabel="더 정하기"
          confirmLabel="빼고 추가"
          tone="action"
          onConfirm={() => setSending(true)}
          onClose={() => setAskingLeft(false)}
        />
      )}
      {sending && <SendDialog upload={upload} groups={groups} status={status} defaultGroupIds={defaultGroupIds} excluded={excluded} onClose={() => setSending(false)} />}
      {upload.leaving && (
        <ConfirmDialog
          label="업로드 그만두기"
          message="업로드를 그만둘까요?"
          detail="지금까지 정한 시간과 장소는 저장되지 않아요."
          cancelLabel="계속하기"
          confirmLabel="그만두기"
          tone="action"
          onConfirm={upload.close}
          onClose={upload.stay}
        />
      )}
    </section>
  );
}

function Reading({ upload }: { upload: PhotoUploadState }) {
  const done = upload.reading.filter((p) => p.small);
  const read = done.filter((p) => p.read).length;
  const latest = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    latest.current?.scrollIntoView?.({ block: 'nearest' });
  }, [done.length]);
  return (
    <div className="upload__reading">
      <h2 role="status">
        사진에서 시간과 장소를
        <br />
        읽고 있어요
      </h2>
      <div className="upload__reading-grid" aria-hidden>
        {upload.reading.map((p) => (
          <span key={p.id} ref={p.small && p.id === done[done.length - 1]?.id ? latest : undefined} className={p.small ? 'is-read' : ''}>
            {p.small && <img src={p.small} alt="" />}
            {p.small && <i className={p.read ? '' : 'is-left'}>{p.read ? <Check size={14} strokeWidth={3} /> : '?'}</i>}
          </span>
        ))}
      </div>
      <dl>
        <div>
          <dt>읽은 사진</dt>
          <dd>{read}</dd>
        </div>
        <div>
          <dt>남은 사진</dt>
          <dd>{done.length - read}</dd>
        </div>
      </dl>
    </div>
  );
}

/**
 * A photo pulled up out of 남은 사진 follows the finger (a copy, moved by
 * hand — no render per frame) over the gaps and places marked `data-drop`;
 * near the list's edges the list scrolls. Sideways it's the strip's own scroll.
 */
function useDragOut(scroller: { current: HTMLDivElement | null }, onHold: (id: string | null) => void, onDrop: (id: string, target: HTMLElement) => void) {
  const dropRef = useRef(onDrop);
  dropRef.current = onDrop;
  const dragged = useRef(false);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const start = (event: ReactPointerEvent<HTMLElement>, photo: UploadShot) => {
    if (!event.isPrimary || event.button > 0) return;
    stop.current?.();
    const [x0, y0, pointer] = [event.clientX, event.clientY, event.pointerId];
    let [y, frame] = [y0, 0];
    let ghost: HTMLImageElement | null = null;
    let hot: HTMLElement | null = null;
    const scroll = () => {
      const list = scroller.current;
      if (list) {
        const box = list.getBoundingClientRect();
        const edge = Math.min(80, box.height / 4);
        if (y < box.top + edge) list.scrollTop -= 7;
        else if (y > box.bottom - edge && y < box.bottom) list.scrollTop += 7;
      }
      frame = requestAnimationFrame(scroll);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      if (!ghost) {
        const [dx, up] = [Math.abs(e.clientX - x0), y0 - e.clientY];
        if (up < 8 || dx > up * 1.5) return;
        ghost = document.createElement('img');
        ghost.src = photo.small;
        ghost.className = 'upload__ghost';
        document.body.append(ghost);
        onHold(photo.id);
        frame = requestAnimationFrame(scroll);
      }
      y = e.clientY;
      ghost.style.translate = `${e.clientX}px ${e.clientY}px`;
      const over = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-drop]') ?? null;
      if (over !== hot) {
        hot?.classList.remove('is-hot');
        hot = over;
        hot?.classList.add('is-hot');
      }
    };
    const finish = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      cancelAnimationFrame(frame);
      ghost?.remove();
      hot?.classList.remove('is-hot');
      stop.current = null;
    };
    const cancel = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      finish();
      if (ghost) onHold(null);
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      const target = hot;
      finish();
      if (!ghost) return;
      dragged.current = true;
      window.setTimeout(() => (dragged.current = false), 0);
      if (target) dropRef.current(photo.id, target);
      else onHold(null);
    };
    stop.current = finish;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  };
  return { start, justDragged: () => dragged.current };
}

/** Places around a spot, for the sheet to offer; none near a 제외 주소 (its coordinates aren't asked about). */
function useAround(service: PlaceSearchService | null, center: [number, number] | null, excluded: ExcludedPlace[]): PlaceRef[] {
  const [around, setAround] = useState<PlaceRef[]>([]);
  const key = center?.join() ?? '';
  useEffect(() => {
    setAround([]);
    if (!service || !center || isExcluded({ center }, excluded)) return;
    const controller = new AbortController();
    void service.nearby(center, { limit: 8, signal: controller.signal }).then((places) => {
      if (!controller.signal.aborted) setAround(places.filter((p) => !isExcluded(p, excluded)));
    });
    return () => controller.abort();
    // By the spot's coordinates: the array itself is new every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [service, key]);
  return around;
}

interface EditSheetProps {
  start: Editing;
  photos: UploadShot[];
  days: string[];
  today: string;
  excluded: ExcludedPlace[];
  searchService: PlaceSearchService | null;
  onSave(patch: { day?: string; minutes?: number; place: PlaceRef }): void;
  onDrop(): void;
  onClose(): void;
}

/** A photo's day, time and place (or only a stop's place), up from the bottom. */
function EditSheet({ start, photos, days, today, excluded, searchService, onSave, onDrop, onClose }: EditSheetProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const backdrop = useBackdropTap(dialogRef);
  const [{ day, minutes, gap }, setWhen] = useState({ day: start.day, minutes: start.minutes, gap: start.gap });
  const [place, setPlace] = useState(start.place);
  const [timing, setTiming] = useState(false);
  const [query, setQuery] = useState('');
  const photo = photos.find((p) => p.id === start.ids[0]);
  useEffect(() => {
    if (dialogRef.current) showModalQuietly(dialogRef.current);
  }, []);

  // Where the photo is, as well as can be told: its own coordinates, else the place it follows (or comes before).
  const near = photo?.own ?? gap.prev?.center ?? gap.next?.center ?? null;
  const around = useAround(searchService, near, excluded);
  const search = usePlaceSearch(searchService, query, () => near ?? undefined);
  const typed = near && typedPlace(near, query);

  const toDay = (next: string) => {
    if (next === day || next > today) return;
    // A time read from the photo stays with it; one that was only guessed is guessed again.
    const own = photo?.minutes ?? null;
    const latest = latestOf(next);
    if (own !== null && own <= latest) return setWhen({ day: next, minutes: own, gap: gapAt(photos, next, own, latest, photo?.id) });
    const gaps = uploadGaps(photos, next, latest, photo?.id);
    const last = gaps[gaps.length - 1];
    setWhen({ day: next, gap: last, minutes: gaps.length > 1 ? gapMiddle(last) : Math.min(12 * 60, last.hi) });
  };
  const nudge = (by: number) => setWhen((now) => ({ ...now, minutes: Math.max(gap.lo, Math.min(gap.hi, Math.floor(now.minutes) + by)) }));
  const wide = gap.lo === 0 && gap.hi === latestOf(day);

  const row = (p: PlaceRef, sub?: string) => {
    const on = !!place && sameStop(place, p);
    return (
      <li key={p.id}>
        <button type="button" className={`upload-edit__opt ${on ? 'is-on' : ''}`} aria-pressed={on} onClick={() => setPlace(p)}>
          <PlaceSticker place={p} />
          <span>
            <b>{p.name}</b>
            {(sub ?? p.address) && <small>{sub ?? p.address}</small>}
          </span>
        </button>
      </li>
    );
  };
  const read = photo?.readPlace ?? null;
  const known = [read, gap.prev, gap.next].filter((p): p is PlaceRef => !!p).filter((p, i, all) => all.findIndex((q) => sameStop(p, q)) === i);
  const others = around.filter((p) => !known.some((k) => sameStop(k, p)));
  // The one picked is always there to see, even found by a search since cleared.
  const picked = place && ![...known, ...others].some((p) => sameStop(p, place)) ? place : null;

  return (
    <dialog
      ref={dialogRef}
      className="upload-edit"
      aria-label={start.scope === 'place' ? '장소 바꾸기' : '시간과 장소'}
      onClose={(event) => {
        event.stopPropagation();
        onClose();
      }}
      onCancel={(event) => event.stopPropagation()}
      onPointerDown={backdrop.onPointerDown}
      onPointerUp={backdrop.onPointerUp}
      onClick={(event) => {
        event.stopPropagation();
        if (backdrop.isBackdropTap(event.target)) dialogRef.current?.close();
      }}
    >
      <div className="upload-edit__body">
        <div className="upload-edit__head">
          {photo && <img src={photo.small} alt="" />}
          {start.scope === 'place' ? (
            <h3>장소 바꾸기</h3>
          ) : (
            <div>
              <div className="upload-edit__days">
                {[...new Set([...days, day])].sort().map((d) => (
                  <button key={d} type="button" className={d === day ? 'is-on' : ''} aria-pressed={d === day} onClick={() => toDay(d)}>
                    {galleryDayLabel(d, today)}
                  </button>
                ))}
                <label>
                  다른 날
                  <input type="date" max={today} aria-label="다른 날" value="" onChange={(event) => event.target.value && toDay(event.target.value)} />
                </label>
              </div>
              <button type="button" className={`upload-edit__time ${timing ? 'is-open' : ''}`} aria-expanded={timing} aria-label={`${clock(minutes)}, 시간 바꾸기`} onClick={() => setTiming((on) => !on)}>
                {clock(minutes)}
                <ChevronDown size={22} strokeWidth={2.2} aria-hidden />
              </button>
            </div>
          )}
        </div>
        {timing && start.scope === 'photo' && (
          <div className="upload-edit__slider">
            <div>
              <button type="button" aria-label="5분 전" onClick={() => nudge(-5)}>
                <Minus size={20} strokeWidth={2.4} />
              </button>
              <input
                type="range"
                min={gap.lo}
                max={Math.max(gap.lo, gap.hi)}
                value={Math.floor(minutes)}
                aria-label="찍은 시간"
                aria-valuetext={clock(minutes)}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  setWhen((now) => ({ ...now, minutes: value }));
                }}
              />
              <button type="button" aria-label="5분 뒤" onClick={() => nudge(5)}>
                <Plus size={20} strokeWidth={2.4} />
              </button>
            </div>
            <p>
              <span>
                {clock(gap.lo)} {gap.prev?.name}
              </span>
              {!wide && (
                <button type="button" onClick={() => setWhen((now) => ({ ...now, gap: { ...now.gap, lo: 0, hi: latestOf(day), prev: null, next: null } }))}>
                  하루 전체에서
                </button>
              )}
              <span>
                {clock(gap.hi)} {gap.next?.name}
              </span>
            </p>
          </div>
        )}
        <label className="upload-edit__find">
          <Search size={20} strokeWidth={2.2} aria-hidden />
          <input value={query} maxLength={40} enterKeyHint="search" placeholder="장소 검색 또는 직접 입력" aria-label="장소 검색 또는 직접 입력" onChange={(event) => setQuery(event.target.value)} />
        </label>
        <ul className="upload-edit__places">
          {query.trim() ? (
            <>
              {search.results.filter((p) => !isExcluded(p, excluded)).map((p) => row(p))}
              {typed && (
                <li>
                  <button type="button" className={`upload-edit__opt ${place?.id === typed.id ? 'is-on' : ''}`} aria-pressed={place?.id === typed.id} onClick={() => setPlace(typed)}>
                    <i aria-hidden>
                      <PenLine size={20} strokeWidth={2.2} />
                    </i>
                    <span>
                      <b>'{typed.name}' 그대로 쓰기</b>
                      <small>{photo?.own ? '사진을 찍은 자리에 표시돼요' : `${(gap.prev ?? gap.next)?.name} 자리에 표시돼요`}</small>
                    </span>
                  </button>
                </li>
              )}
              {search.status === 'done' && !search.results.length && !typed && <li className="upload-edit__label">찾은 장소가 없어요. 다른 이름으로 검색해 주세요.</li>}
            </>
          ) : (
            <>
              {picked && row(picked)}
              {known.length > 0 && <li className="upload-edit__label">{read && known.length === 1 ? '사진에서 읽은 장소' : '앞뒤로 간 장소'}</li>}
              {known.map((p) => row(p, p === read ? '사진에서 읽은 장소' : undefined))}
              {others.length > 0 && <li className="upload-edit__label">그 근처 장소</li>}
              {others.map((p) => row(p))}
              {!picked && !known.length && !others.length && <li className="upload-edit__label">이 사진을 찍은 장소를 검색해 주세요.</li>}
            </>
          )}
        </ul>
        {start.placed && start.scope === 'photo' && (
          <button
            type="button"
            className="upload-edit__drop"
            onClick={() => {
              dialogRef.current?.close();
              onDrop();
            }}
          >
            이 사진 빼기
          </button>
        )}
      </div>
      <div className="upload-edit__foot">
        <button type="button" onClick={() => dialogRef.current?.close()}>
          취소
        </button>
        <button
          type="button"
          className="is-action"
          disabled={!place}
          onClick={() => {
            if (!place) return;
            onSave(start.scope === 'place' ? { place } : { day, minutes, place });
            dialogRef.current?.close();
          }}
        >
          {start.placed ? '저장' : '넣기'}
        </button>
      </div>
    </dialog>
  );
}

/** 그룹에 보내기, as the camera's last step: TODAY always, any groups besides. */
function SendDialog({ upload, groups, status, defaultGroupIds, excluded, onClose }: Pick<PhotoUploadScreenProps, 'upload' | 'groups' | 'status' | 'excluded'> & { defaultGroupIds: readonly string[]; onClose(): void }) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const backdrop = useBackdropTap(dialogRef);
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set([...defaultGroupIds, ...(upload.groupId ? [upload.groupId] : [])]));
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const ids = groups.filter((g) => picked.has(g.id)).map((g) => g.id);
  const placed = upload.photos.filter(isPlaced);
  const kept = placed.filter((p) => isExcluded(p.place, excluded)).length;
  const send = async () => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    // Null once everything went: the whole screen is gone by then.
    const failed = await upload.add(ids, (done, of) => setProgress({ done, of }));
    if (failed === null) return;
    setBusy(false);
    setProgress(null);
    setProblem(failed);
  };

  return (
    <dialog
      ref={dialogRef}
      className="group-send ticket-dialog"
      aria-label="그룹에 보내기"
      onClose={(event) => {
        event.stopPropagation();
        if (upload.isAdded()) upload.askLeave();
        onClose();
      }}
      onCancel={(event) => {
        event.stopPropagation();
        // Half sent isn't a place to stop: it ends by itself.
        if (busy) event.preventDefault();
      }}
      onPointerDown={backdrop.onPointerDown}
      onPointerUp={backdrop.onPointerUp}
      onClick={(event) => {
        event.stopPropagation();
        if (!busy && backdrop.isBackdropTap(event.target)) dialogRef.current?.close();
      }}
    >
      <div className="ticket-dialog__main group-send__main">
        <h3 className="group-send__title">그룹에 보내기</h3>
        <p className="group-send__lead">{placed.length}장을 보낼 그룹을 골라 주세요.</p>
        <ul className="group-send__list" role="group" aria-label="보낼 곳">
          <li>
            <div className="group-send__item is-on" aria-label="TODAY · 항상 추가돼요">
              <span className="group-send__spot group-send__spot--today" aria-hidden>
                <CalendarCheck size={20} strokeWidth={2.2} />
              </span>
              <span className="group-send__name">TODAY</span>
              <span className="group-send__count">MY</span>
              <span className="group-send__default">기본</span>
            </div>
          </li>
          {status !== 'unavailable' &&
            groups.map((g) => {
              const on = picked.has(g.id);
              const cover = effectiveCover(g);
              return (
                <li key={g.id}>
                  <button
                    type="button"
                    className={`group-send__item ${on ? 'is-on' : ''}`}
                    aria-pressed={on}
                    disabled={busy}
                    onClick={() =>
                      setPicked((now) => {
                        const next = new Set(now);
                        if (!next.delete(g.id)) next.add(g.id);
                        return next;
                      })
                    }
                  >
                    <svg className={`group-send__cover ${cover.tintClass}`} viewBox="0 0 100 100" aria-hidden>
                      <GroupCover cover={cover.cover} photo={cover.photo} />
                    </svg>
                    <span className="group-send__name">{g.name}</span>
                    <span className="group-send__count">{g.members.length}명</span>
                    <span className="group-send__check" aria-hidden>
                      {on && <Check size={16} strokeWidth={3} />}
                    </span>
                  </button>
                </li>
              );
            })}
        </ul>
        {kept > 0 && ids.length > 0 && <p className="group-send__empty">제외 주소에서 찍은 {kept}장은 그룹에 보내지 않고 TODAY에만 남겨요.</p>}
        {problem && (
          <p className="group-send__problem" role="alert">
            {problem}
          </p>
        )}
      </div>
      <div className="ticket-dialog__stub ticket-dialog__split">
        <button type="button" disabled={busy} onClick={() => dialogRef.current?.close()}>
          {upload.isAdded() ? '닫기' : '이전'}
        </button>
        <button type="button" className="is-action" disabled={busy} onClick={() => void send()}>
          {progress ? `${progress.done} / ${progress.of}` : busy ? '추가하는 중…' : '전송'}
        </button>
      </div>
    </dialog>
  );
}
