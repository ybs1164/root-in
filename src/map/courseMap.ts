import { pinPlaceLook, poiAppearance, poiStickerUrl } from '../domain/poiAppearance';
import type { AreaLabel, AreaShapes } from '../domain/adminAreas';
import type { MapViewport } from '../domain/districtMap';
import type { PlaceRef } from '../types/course';
import { pinGlyphSvg } from '../lib/pinGlyphs';
import { HEART_PATH, ROUND_BOX, STAR_PATH } from '../lib/pingPaths';
import type { PingLook } from '../domain/dayPings';
import type { PlaceKind } from '../domain/placeKinds';
import { stickerColumns, type StageMark } from '../domain/stageMarks';

/** A group ping's long-pressed shape other than the pin, centred on its spot (TODAY's outlines). */
function roundShapeSvg(shape: 'dot' | 'star' | 'heart'): string {
  const { x, y, w, h } = ROUND_BOX;
  const body = shape === 'dot' ? '<circle cx="12" cy="12" r="8.5"/>' : `<path d="${shape === 'star' ? STAR_PATH : HEART_PATH}"/>`;
  return `<svg viewBox="${x} ${y} ${w} ${h}" fill="currentColor" aria-hidden="true" focusable="false">${body}</svg>`;
}

export interface MapPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/**
 * Everything the UI needs from a map. Components talk only to this, so the
 * Kakao SDK and the MapLibre fallback stay swappable (CLAUDE.md).
 */
export interface CourseMap {
  readonly provider: 'kakao' | 'maplibre';
  /** Numbered markers for the stops, joined by a dashed straight line. */
  setCourse(stops: PlaceRef[]): void;
  /** The phone's own position (a dot, not tappable); null hides it. */
  setMyLocation(center: [number, number] | null): void;
  /** Saved pins, colored/iconed by category. Drawn under the course markers. */
  setPins(pins: PinMarker[]): void;
  /** Public places visible at neighborhood scale, below saved pins. */
  setNearbyPlaces(places: PlaceRef[]): void;
  /**
   * The steps' marks: area names and my pings' stickers; [] clears them.
   * `onSpot`: a sticker was tapped. `sizedAtMpp`: the meters per pixel the
   * marks were laid out at — the stickers grow and shrink with the map from
   * there (`--stage-grow`), at most `growMax` times.
   */
  setStageMarks(marks: StageMark[], onSpot?: (mark: StageMark) => void, sizedAtMpp?: number, growMax?: number): void;
  /** We Now: a group's pings (dots, each member's latest as their face); [] clears them. Not tappable. */
  setGroupPings(marks: GroupPingMark[]): void;
  /** A faint dashed line (e.g. "이 카테고리 잇기"); not a saved course. */
  setGuideLine(points: [number, number][] | null): void;
  /**
   * Administrative-area map of the visible area: hides the SDK's own tiles
   * under the background color and draws the squared-off sub-areas of the focus
   * above its whole neighbors, with their names. null restores the tiles.
   * Polygons are only redrawn when `parts` / `others` are new arrays, so a
   * labels-only update is cheap.
   */
  setAreaMap(shapes: AreaShapes | null): void;
  /** Repaints the areas from the colour tokens (after the 기본/다크 switch). */
  refreshColors(): void;
  /** Shows or fades out the faint tint over the 읍면동 in the middle (out while a route is on show, as its names are). */
  setAreaTint(shown: boolean): void;
  /**
   * Resolves once the map has finished moving there (never rejects).
   * `glideMs` overrides how long the glide takes (e.g. to keep pace with the
   * route title sliding over when stepping between routes).
   */
  fitCourse(padding: MapPadding, glideMs?: number): Promise<void>;
  /** Fits arbitrary points (pins, a guide line). Resolves once the move ends. */
  fitPoints(points: [number, number][], padding: MapPadding, glideMs?: number): Promise<void>;
  focus(center: [number, number], padding?: MapPadding): void;
  /**
   * Pans so `center` sits in the middle of the map, leaving the zoom as it
   * is — or `dropPx` below the middle (a card standing over it needs the room).
   */
  centerOn(center: [number, number], dropPx?: number): void;
  /**
   * After `centerOn` with a drop (a card over the place), the user's zooming
   * stays on the place; this ends that once the card is closed.
   */
  releaseAnchor(): void;
  /** Turns one-finger / mouse dragging of the map on or off (off while a route is drawn over pins). */
  setPanEnabled(enabled: boolean): void;
  /** Turns the user's own zooming (pinch, wheel, double tap) on or off; moves the app makes still zoom. */
  setZoomEnabled(enabled: boolean): void;
  /**
   * Holds the user's zooming out to at most `outBy` times farther out than
   * the map is now (1: not at all); null lets go. The app's own moves let go of it.
   */
  holdZoomOut(outBy: number | null): void;
  /** The place under a point on the page (client pixels); null off the map. */
  lonLatAt(clientX: number, clientY: number): [number, number] | null;
  getCenter(): [number, number];
  /** Call after the container changes size (e.g. sheet resize, rotation). */
  resize(): void;
  destroy(): void;
}

export interface PinMarker {
  id: string;
  center: [number, number];
  name: string;
  /** The pinned place: the map draws it as its POI (sticker and name), nothing more. */
  place: PlaceRef;
  selected?: boolean;
}

export interface GroupPingMark {
  /** Whose ping, and its place in their day (0 = first): the lines between them are drawn from these. */
  member: string;
  seq: number;
  center: [number, number];
  /** CSS colour of the member. */
  color: string;
  /** Their latest ping: drawn as their face (their profile photo, or the default one). */
  face?: { photo: string | null; /** On a spot with several of their pings: which one the face is. */ seq?: number };
  /** Someone else is picked: this one steps back. */
  faded?: boolean;
  /** The place's name under it (the picked member's pings only). */
  label?: string;
  /** The photos sent from there, oldest first, stacked as the ping's head: the newest on top. */
  photos?: string[];
  /** The ping tapped on (its place is in the panel under the group's title). */
  selected?: boolean;
  /** Of a selected ping's stacked photos, the one in the panel (none = the newest). */
  selectedPhoto?: number;
  /** Someone else in the group pinged the same place: an aurora edge instead of the member's colour. */
  together?: boolean;
  /**
   * A ping drawn by its place's shared mark (`sharedPlaces`): nothing to see,
   * only the spot where this member's lines meet, under the shared ping.
   */
  ghost?: boolean;
  /** A shared place: the members who are there now (it's their latest ping), in a row over its ping. */
  faces?: { member: string; seq: number; color: string; photo: string | null }[];
  /**
   * The stickers of a spot with several: a column per member (first come
   * first), side by side and a little overlapping; row 0 stands on the spot,
   * each further one of the same member's goes a row down.
   */
  stickers?: { member: string; seq: number; kind: PlaceKind; /** Which of that ping's photos it came with. */ photo?: number; column: number; row: number }[];
  /** A shared place: whose ping each of `photos` came from, and which of that ping's photos it is. */
  photoOf?: { member: string; seq: number; photo: number }[];
  /** The shape its member long-pressed it into in this group (not on a face or a shared place); none = the pin. */
  shape?: PingLook;
  /** Its place's sticker: drawn on the spot instead of the plain pin (unless another shape was picked; under the face on the latest). */
  kind?: PlaceKind;
}

export interface CourseMapOptions {
  center: [number, number];
  onStopClick?: (index: number) => void;
  onPinClick?: (id: string) => void;
  onNearbyPlaceClick?: (place: PlaceRef) => void;
  /** Long-press (touch) on the map itself. */
  onLongPress?: (center: [number, number]) => void;
  /** The visible area, once the map settles after a pan/zoom (and at start). */
  onViewportChange?: (viewport: MapViewport) => void;
  /** The map's centre while it moves (every step of a pan, zoom or glide), before it settles. */
  onMove?: (center: [number, number]) => void;
}

export const SEOUL_CENTER: [number, number] = [126.978, 37.5665];

/** Credit line for the boundary data (KOGL Type 1 requires it). */
export const ADMIN_ATTRIBUTION = '행정경계: 통계청 SGIS · admdongkor | 지도·시설: © OpenStreetMap';

/** Shared marker DOM so both map providers look identical. */
export function createMarkerElement(label: string, variant: 'stop', onClick?: () => void): HTMLElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = `map-marker map-marker--${variant}`;
  el.textContent = label;
  el.setAttribute('aria-label', `${label}번 장소`);
  // Its place in the route, for the lines the app draws between stops.
  el.dataset.stop = label;
  if (onClick) {
    el.addEventListener('click', (event) => {
      event.stopPropagation();
      onClick();
    });
  } else {
    el.tabIndex = -1;
  }
  return el;
}

/** A mark on the map's steps (domain/stageMarks.ts); stickers take taps, names go through to the map. */
export function createStageMarkElement(mark: StageMark, onSpot?: (mark: StageMark) => void): HTMLElement {
  const el = document.createElement('div');
  el.className = `map-stage-mark map-stage-mark--${mark.kind}`;
  const tapTarget = () => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'map-stage-mark__tap';
    button.setAttribute('aria-label', mark.ping?.name ?? mark.label);
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      onSpot?.(mark);
    });
    return button;
  };
  if (mark.kind === 'sort') {
    const kinds = mark.kinds ?? [];
    el.style.setProperty('--columns', String(stickerColumns(kinds.length)));
    for (const kind of kinds) {
      const sticker = poiStickerUrl(kind);
      if (!sticker) continue;
      const image = document.createElement('img');
      image.alt = '';
      image.draggable = false;
      image.decoding = 'async';
      image.src = sticker;
      el.append(image);
    }
    if (mark.caption) {
      const caption = document.createElement('span');
      caption.className = 'map-stage-mark__caption';
      caption.textContent = mark.caption;
      el.append(caption);
    }
    if (mark.ping) el.append(tapTarget());
    return el;
  }
  const label = document.createElement('span');
  label.textContent = mark.label;
  el.append(label);
  return el;
}

export function createNearbyPlaceElement(place: PlaceRef, onClick?: (place: PlaceRef) => void): HTMLElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = `map-nearby-place${place.id.startsWith('landmark:') ? ' map-nearby-place--landmark' : ''}`;
  if ('importance' in place && place.importance === 0) el.classList.add('map-nearby-place--major');
  el.dataset.kind = place.kind;
  el.title = place.name;
  el.setAttribute('aria-label', `${place.name}${place.category ? ` · ${place.category}` : ''}`);
  const appearance = poiAppearance(place);
  el.style.setProperty('--poi-size', `${appearance.size}px`);
  el.style.setProperty('--poi-art-scale', String(appearance.artScale));
  // Scaled art can reach below its square: keep the name clear of it.
  if (appearance.sticker && appearance.below) el.style.setProperty('--poi-art-below', `${appearance.below}px`);
  el.dataset.sizeSource = appearance.source;
  const art = document.createElement('div');
  art.className = 'map-nearby-place__art';
  const fallback = () => {
    el.classList.remove('map-nearby-place--sticker');
    art.remove();
  };
  if (appearance.sticker) {
    el.classList.add('map-nearby-place--sticker');
    const image = document.createElement('img');
    image.alt = '';
    image.draggable = false;
    image.decoding = 'async';
    image.addEventListener('error', fallback, { once: true });
    image.src = appearance.sticker;
    art.append(image);
    el.append(art);
  }
  const name = document.createElement('span');
  name.textContent = place.name;
  el.append(name);
  el.addEventListener('click', (event) => { event.stopPropagation(); onClick?.(place); });
  return el;
}

/** Reuse nearby markers across pans without disturbing pins or route stops. */
export function syncNearbyPlaces<M>(
  current: Map<string, M>, places: PlaceRef[],
  ops: { create(place: PlaceRef): M; remove(marker: M): void },
): void {
  const wanted = new Set(places.map((p) => p.id));
  for (const [id, marker] of current) if (!wanted.has(id)) { ops.remove(marker); current.delete(id); }
  for (const place of places) if (!current.has(place.id)) current.set(place.id, ops.create(place));
}

/** Where you are: a dot with a soft ring. Taps go through to the map. */
export function createMyLocationElement(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'map-me';
  el.setAttribute('aria-label', '내 위치');
  el.setAttribute('role', 'img');
  const label = document.createElement('span');
  label.className = 'map-me__label';
  label.textContent = '내 위치';
  el.append(label);
  return el;
}

/** An area's name on the map: not a button, taps go through to the map. */
export function createAreaLabelElement(label: AreaLabel): HTMLElement {
  const el = document.createElement('div');
  el.className = `map-area-label${label.part ? '' : ' map-area-label--other'}`;
  el.textContent = label.name;
  el.setAttribute('aria-hidden', 'true');
  return el;
}

/**
 * Keeps one marker per label key: a label that only moved is moved, not
 * rebuilt, and markers for labels no longer shown are removed.
 */
export function syncAreaLabels<M>(
  current: Map<string, { label: AreaLabel; marker: M }>,
  labels: AreaLabel[],
  ops: { create(label: AreaLabel): M; move(marker: M, label: AreaLabel): void; remove(marker: M): void },
): void {
  const wanted = new Map(labels.map((l) => [`${l.part ? 'p' : 'o'}:${l.key}:${l.name}`, l]));
  for (const [id, entry] of current) {
    if (!wanted.has(id)) {
      ops.remove(entry.marker);
      current.delete(id);
    }
  }
  for (const [id, label] of wanted) {
    const entry = current.get(id);
    if (!entry) current.set(id, { label, marker: ops.create(label) });
    else if (entry.label.at[0] !== label.at[0] || entry.label.at[1] !== label.at[1]) {
      ops.move(entry.marker, label);
      entry.label = label;
    }
  }
}

/** The default profile picture (lucide's UserRound), as on the profile button. */
const DEFAULT_FACE_SVG =
  '<svg viewBox="0 0 24 24" width="60%" height="60%" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/></svg>';

function faceElement(photo: string | null): HTMLElement {
  const face = document.createElement('span');
  face.className = 'group-ping__face';
  if (photo) {
    const img = document.createElement('img');
    img.src = photo;
    img.alt = '';
    face.append(img);
  } else face.innerHTML = DEFAULT_FACE_SVG;
  return face;
}

/** How far apart a spot's stickers stand, across and down (44px wide and high, so they overlap a little). */
const STICKER_STEP_PX = { column: 30, row: 34 };

/**
 * A spot's stickers: a column per member, centred on the spot, their further
 * ones going down it — each a little over the one before, tilted a touch
 * either way, and telling a tap whose (and which photo's) it is. One alone
 * stands straight. A picture that fails is dropped; if none is left, the
 * plain pin comes back (or the face's own tail). Returns whether any is drawn.
 */
function appendStickers(el: HTMLElement, mark: GroupPingMark): boolean {
  const all = mark.stickers ?? (mark.kind ? [{ member: mark.member, seq: mark.seq, kind: mark.kind, photo: undefined, column: 0, row: 0 }] : []);
  const drawn = all.flatMap((s) => {
    const url = poiStickerUrl(s.kind);
    return url ? [{ ...s, url }] : [];
  });
  if (!drawn.length) return false;
  const columns = Math.max(...drawn.map((s) => s.column)) + 1;
  // Row by row, so a lower sticker lies over the one above it.
  for (const s of [...drawn].sort((a, b) => a.row - b.row || a.column - b.column)) {
    const art = document.createElement('span');
    art.className = 'group-ping__sticker';
    if (drawn.length > 1) {
      art.classList.add('group-ping__sticker--shared');
      art.style.setProperty('--shift', `${(s.column - (columns - 1) / 2) * STICKER_STEP_PX.column}px`);
      art.style.setProperty('--drop', `${s.row * STICKER_STEP_PX.row}px`);
      art.style.setProperty('--tilt', `${(s.column + s.row) % 2 ? 6 : -6}deg`);
    }
    if (mark.stickers) {
      art.dataset.member = s.member;
      art.dataset.seq = String(s.seq);
      if (s.photo !== undefined) art.dataset.photo = String(s.photo);
    }
    const image = document.createElement('img');
    image.alt = '';
    image.draggable = false;
    image.decoding = 'async';
    image.src = s.url;
    image.addEventListener(
      'error',
      () => {
        art.remove();
        if (el.querySelector('.group-ping__sticker')) return;
        el.classList.remove('has-sticker');
        if (mark.face) return;
        const pin = document.createElement('span');
        pin.className = 'group-ping__pin';
        pin.innerHTML = pinGlyphSvg('pin');
        el.prepend(pin);
      },
      { once: true },
    );
    art.append(image);
    el.append(art);
  }
  // The name goes under the lowest row.
  el.style.setProperty('--sticker-drop', `${Math.max(...drawn.map((s) => s.row)) * STICKER_STEP_PX.row}px`);
  el.classList.add('has-sticker');
  return true;
}

export function createGroupPingElement(mark: GroupPingMark): HTMLElement {
  const el = document.createElement('div');
  if (mark.ghost) {
    el.className = 'group-ping group-ping--ghost';
    el.dataset.member = mark.member;
    el.dataset.seq = String(mark.seq);
    el.setAttribute('aria-hidden', 'true');
    return el;
  }
  el.className = `group-ping${mark.face ? ' group-ping--face' : ' group-ping--pin'}${mark.faces?.length ? ' has-faces' : ''}${mark.faded ? ' is-faded' : ''}${mark.selected ? ' is-selected' : ''}${mark.photos?.length ? ' has-photo' : ''}${mark.together ? ' is-together' : ''}`;
  el.style.setProperty('--member', mark.color);
  el.dataset.member = mark.member;
  el.dataset.seq = String(mark.seq);
  el.setAttribute('aria-hidden', 'true');
  // The place's sticker(s) standing on the spot, as on the main map (the face, if any, above).
  const stickered = (!mark.shape || !!mark.face) && appendStickers(el, mark);
  if (mark.face) {
    const face = faceElement(mark.face.photo);
    if (mark.face.seq !== undefined) {
      face.dataset.member = mark.member;
      face.dataset.seq = String(mark.face.seq);
    }
    el.append(face);
  } else if (!stickered) {
    // A ping, not a bare dot: the pin glyph in the member's colour, its tip on the spot.
    // Or the shape long-pressed for it: a dot, star or heart centred on the
    // spot; 투명 keeps the pin's box (still pressable) with nothing drawn.
    const shape = mark.shape ?? 'pin';
    const pin = document.createElement('span');
    pin.className = `group-ping__pin${shape === 'pin' ? '' : ` group-ping__pin--${shape}`}`;
    pin.innerHTML = shape === 'pin' || shape === 'transparent' ? pinGlyphSvg('pin') : roundShapeSvg(shape);
    el.append(pin);
  }
  // A shared place: whoever is there now, side by side over its one ping
  // (each tells a tap whose it is).
  if (mark.faces?.length) {
    const row = document.createElement('span');
    row.className = 'group-ping__faces';
    for (const f of mark.faces) {
      const face = faceElement(f.photo);
      face.style.setProperty('--member', f.color);
      face.dataset.member = f.member;
      face.dataset.seq = String(f.seq);
      row.append(face);
    }
    el.append(row);
  }
  // The photos over the ping: small rounded prints in the member's colour on
  // top of its pin (or face, if it's their latest), one over the other with
  // room between — each later one above the one before.
  const picked = mark.selected ? (mark.selectedPhoto ?? (mark.photos?.length ?? 0) - 1) : -1;
  (mark.photos ?? []).forEach((photo, i) => {
    const head = document.createElement('span');
    head.className = 'group-ping__photo';
    head.style.setProperty('--stack', String(i));
    // Which of the place's photos a tap on it opens (and, on a shared place, whose).
    const of = mark.photoOf?.[i];
    head.dataset.photo = String(of ? of.photo : i);
    if (of) {
      head.dataset.member = of.member;
      head.dataset.seq = String(of.seq);
    }
    if (i === picked) head.classList.add('is-picked');
    // The picked one swells upward: the ones stacked over it step up out of its way.
    else if (picked >= 0 && i > picked) head.classList.add('is-lifted');
    const img = document.createElement('img');
    img.src = photo;
    img.alt = '';
    img.draggable = false;
    head.append(img);
    el.append(head);
  });
  if (mark.label) {
    const label = document.createElement('span');
    label.className = 'group-ping__label';
    label.textContent = mark.label;
    el.append(label);
  }
  return el;
}

export function createPinElement(pin: PinMarker, onClick?: (id: string) => void): HTMLElement {
  // A pinned place carries no mark of its own (no group icon, no colour): it
  // is drawn exactly as the nearby POI it replaces — its sticker and name.
  const el = createNearbyPlaceElement(pinPlaceLook(pin.place));
  el.classList.add('map-marker--pin');
  if (pin.selected) el.classList.add('is-selected');
  el.setAttribute('aria-label', pin.name);
  // Lets a finger drawing a route over the map find the pin under it.
  el.dataset.pinId = pin.id;
  el.addEventListener('click', (event) => {
    event.stopPropagation();
    onClick?.(pin.id);
  });
  return el;
}

const LONG_PRESS_MS = 550;
const LONG_PRESS_SLOP_PX = 10;

/**
 * Long-press on touch, reported as a container point. Neither map SDK has a
 * touch long-press event, so both providers share this. A right-click
 * (a trackpad's two-finger click) is not a press: it only keeps the
 * browser's own menu off the map. Returns a detach function.
 */
export function attachLongPress(container: HTMLElement, onPress: (x: number, y: number) => void): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let start: { x: number; y: number } | null = null;
  const cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    start = null;
  };
  const point = (clientX: number, clientY: number) => {
    const rect = container.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  };
  const onTouchStart = (event: TouchEvent) => {
    cancel();
    // A second finger means pinch-zoom, not a press.
    if (event.touches.length !== 1) return;
    const touch = event.touches[0];
    start = { x: touch.clientX, y: touch.clientY };
    timer = setTimeout(() => {
      if (!start) return;
      const p = point(start.x, start.y);
      cancel();
      onPress(p.x, p.y);
    }, LONG_PRESS_MS);
  };
  const onTouchMove = (event: TouchEvent) => {
    const touch = event.touches[0];
    if (!start || !touch) return;
    if (Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > LONG_PRESS_SLOP_PX) cancel();
  };
  const onContextMenu = (event: MouseEvent) => event.preventDefault();
  container.addEventListener('touchstart', onTouchStart, { passive: true });
  container.addEventListener('touchmove', onTouchMove, { passive: true });
  container.addEventListener('touchend', cancel);
  container.addEventListener('touchcancel', cancel);
  container.addEventListener('contextmenu', onContextMenu);
  return () => {
    cancel();
    container.removeEventListener('touchstart', onTouchStart);
    container.removeEventListener('touchmove', onTouchMove);
    container.removeEventListener('touchend', cancel);
    container.removeEventListener('touchcancel', cancel);
    container.removeEventListener('contextmenu', onContextMenu);
  };
}
