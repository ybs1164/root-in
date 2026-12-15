/**
 * Decorations on a calendar day: stickers and pen strokes on the ping
 * drawing, plus the app-wide colour theme. Positions are fractions of the
 * drawing box (0..1), so they survive any screen size and the share image.
 */

import type { PolaroidLayout } from './polaroid';
import themeStationery from '../../public/stickers/theme-stationery-20261115/manifest.json';
import cuteThemeStickers from '../../public/stickers/theme-cute-20261116/manifest.json';
import recoveredThemeStickers from '../../public/stickers/theme-recovered-20261116/manifest.json';

/** 'polaroid' (the card's layout) is the share screen's only. */
export type DecorTool = 'sticker' | 'pen' | 'text' | 'theme' | 'pattern' | 'polaroid';

export interface PlacedSticker {
  /** Shared stacking order across ink, stickers and text; higher is in front. */
  order?: number;
  id: string;
  stickerId: string;
  x: number;
  y: number;
  /** Width of the sticker as a fraction of the box. */
  size: number;
  /** Turn in degrees, clockwise (two-finger twist); absent = upright. */
  rotate?: number;
}

/**
 * Pen tools: three kinds of ink, and an eraser that rubs out whatever it
 * passes over (an area, not whole strokes). Eraser passes are strokes too,
 * kept in order, so ink drawn after them isn't erased and undo brings the
 * rubbed-out part back.
 */
export type PenTool = 'pen' | 'crayon' | 'highlighter' | 'neon' | 'eraser';
export type PenWidth = 'thin' | 'medium' | 'thick';

/**
 * Ink colour: a token name (the three base colours, so the theme's main
 * colour follows the theme) or a '#rrggbb' picked from the palette.
 */
export type InkColor = string;

export interface Stroke {
  order?: number;
  tool: PenTool;
  color: InkColor;
  width: PenWidth;
  points: [number, number][];
}

export interface PenSettings {
  tool: PenTool;
  color: InkColor;
  width: PenWidth;
}

// ----- Text boxes -----

export type TextFont = 'app' | 'sans' | 'serif' | 'pen' | 'round' | 'heavy';
export type TextAlign = 'left' | 'center' | 'right';

/** How a text box looks: what the text toolbar sets. Flags are only stored when on. */
export interface TextStyle {
  font: TextFont;
  color: InkColor;
  align: TextAlign;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
}

/** A text box on the drawing, centred on (x, y); lines break only where Enter was pressed. */
export interface PlacedText extends TextStyle {
  order?: number;
  id: string;
  text: string;
  x: number;
  y: number;
  /** Font size as a fraction of the box width. */
  size: number;
  rotate?: number;
}

/** The fonts (Google Fonts, linked in index.html), each with a fallback if it can't load. */
/** `label` is read out (aria); `sample` is what the toolbar shows, written in the font itself. */
export const TEXT_FONTS: { font: TextFont; label: string; sample: string; family: string }[] = [
  // The app's own lettering (Oswald, 도현 for Korean): first, and what a new box starts in (2026-11-02).
  { font: 'app', label: '기본', sample: 'Root', family: "'Oswald', 'Do Hyeon', 'Pretendard', -apple-system, 'Apple SD Gothic Neo', sans-serif" },
  { font: 'sans', label: '고딕', sample: 'Basic', family: "system-ui, -apple-system, 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif" },
  { font: 'serif', label: '명조', sample: 'Serif', family: "'Nanum Myeongjo', serif" },
  { font: 'pen', label: '손글씨', sample: 'Hand', family: "'Nanum Pen Script', cursive" },
  { font: 'round', label: '동글', sample: 'Round', family: "'Jua', sans-serif" },
  // Gothic A1 comes in real heavy weights: Black Han Sans had only one, and
  // bold on it was faked by the browser and smeared.
  { font: 'heavy', label: '두껍게', sample: 'Heavy', family: "'Gothic A1', sans-serif" },
];

/** A text box's font weight: Heavy is thick to begin with (900 when bold), the others 400 / 700. */
export const textWeight = (t: { font: TextFont; bold?: boolean }): number =>
  t.font === 'heavy' ? (t.bold ? 900 : 800) : t.bold ? 700 : 400;

export const textFamily = (font: TextFont): string => (TEXT_FONTS.find((f) => f.font === font) ?? TEXT_FONTS[0]).family;

export const TEXT_EFFECTS: { effect: 'bold' | 'italic' | 'underline' | 'strike'; label: string }[] = [
  { effect: 'bold', label: '굵게' },
  { effect: 'italic', label: '기울임' },
  { effect: 'underline', label: '밑줄' },
  { effect: 'strike', label: '취소선' },
];

export const TEXT_ALIGNS: { align: TextAlign; label: string }[] = [
  { align: 'left', label: '왼쪽 정렬' },
  { align: 'center', label: '가운데 정렬' },
  { align: 'right', label: '오른쪽 정렬' },
];

export const DEFAULT_TEXT_STYLE: TextStyle = { font: 'app', color: 'ink-black', align: 'center' };

export const TEXT_SIZE = 0.07;
/** Pinch limits; the smallest keeps the field at 16px+ on a phone, so iOS doesn't zoom in to type. */
export const TEXT_MIN = 0.05;
export const TEXT_MAX = 0.3;
export const TEXT_MAX_LENGTH = 200;
/** Line height of a text box, in font sizes (the screen and the share image agree on it). */
export const TEXT_LINE_HEIGHT = 1.25;

/** Nothing worth keeping: empty, or only spaces, tabs, line breaks (and invisible zero-width marks). */
export const isBlankText = (text: string): boolean => text.replace(/[\u200b-\u200d\u2060\ufeff]/g, '').trim() === '';

/** A style with the flags that are off left out, so stored boxes stay small. */
export function cleanTextStyle(style: TextStyle): TextStyle {
  const out: TextStyle = { font: style.font, color: style.color, align: style.align };
  for (const { effect } of TEXT_EFFECTS) if (style[effect]) out[effect] = true;
  return out;
}

export interface DayDecor {
  stickers: PlacedSticker[];
  strokes: Stroke[];
  /** Text boxes (absent on days saved before there were any). */
  texts?: PlacedText[];
  /** The day's own colour theme (absent = default); only that day shows it. */
  theme?: ThemeId;
  /** A background pattern behind the day (absent = none); one at a time. */
  pattern?: PatternId;
  /**
   * Share cards only: its title has been put down as a text box (so it can
   * be edited or thrown away like any other, and stays away once it is).
   */
  titled?: true;
  /** Share cards only: how the polaroid lies on the image (absent = DEFAULT_LAYOUT). */
  layout?: PolaroidLayout;
  /** Days only: the pings' place names turned off (absent = shown). */
  hideNames?: true;
  /** Days only: the pings' visit times turned off (absent = shown). */
  hideTimes?: true;
}

export const EMPTY_DECOR: DayDecor = { stickers: [], strokes: [] };

export type DecorPiece =
  | { kind: 'stroke'; index: number; piece: Stroke; order: number }
  | { kind: 'sticker'; index: number; piece: PlacedSticker; order: number }
  | { kind: 'text'; index: number; piece: PlacedText; order: number };

/** Old drawings have no chronology recorded, so retain their original appearance. */
export function decorPieces(decor: DayDecor): DecorPiece[] {
  const pieces: DecorPiece[] = [];
  const add = (kind: DecorPiece['kind'], values: (Stroke | PlacedSticker | PlacedText)[]) => {
    values.forEach((piece, index) => {
      pieces.push({ kind, index, piece, order: piece.order ?? pieces.length } as DecorPiece);
    });
  };
  add('stroke', decor.strokes);
  add('sticker', decor.stickers);
  add('text', decor.texts ?? []);
  return pieces.sort((a, b) => a.order - b.order);
}

/** Assign legacy pieces an order before additions can shift their fallback positions. */
export function withDecorOrder(decor: DayDecor): DayDecor {
  const pieces = decorPieces(decor);
  const orders = new Map(pieces.map((p) => [`${p.kind}:${p.index}`, p.order]));
  return {
    ...decor,
    strokes: decor.strokes.map((p, i) => ({ ...p, order: orders.get(`stroke:${i}`)! })),
    stickers: decor.stickers.map((p, i) => ({ ...p, order: orders.get(`sticker:${i}`)! })),
    ...(decor.texts ? { texts: decor.texts.map((p, i) => ({ ...p, order: orders.get(`text:${i}`)! })) } : {}),
  };
}

export const nextDecorOrder = (decor: DayDecor): number =>
  decorPieces(decor).reduce((max, p) => Math.max(max, p.order), -1) + 1;

/** Selecting a movable piece persists its position above every kind of decoration. */
export function bringDecorToFront(decor: DayDecor, kind: 'sticker' | 'text', id: string): DayDecor {
  const ordered = withDecorOrder(decor);
  const order = nextDecorOrder(ordered);
  // Already alone on top: the very same decor back, so a press on it changes (and saves) nothing.
  const piece = (kind === 'sticker' ? ordered.stickers : (ordered.texts ?? [])).find((p) => p.id === id);
  if (piece && piece.order === order - 1 && decorPieces(ordered).filter((p) => p.order === piece.order).length === 1) return decor;
  if (kind === 'sticker') return { ...ordered, stickers: ordered.stickers.map((p) => p.id === id ? { ...p, order } : p) };
  return { ...ordered, texts: (ordered.texts ?? []).map((p) => p.id === id ? { ...p, order } : p) };
}

/** Original illustrations generated with imagegen; assets are served locally. */
export interface StickerAsset {
  id: string;
  label: string;
  src: string;
}

export const RECOVERED_STICKER_IDS = new Set(recoveredThemeStickers.assets.map(s => s.id));

export const THEME_STICKERS: StickerAsset[] = [...themeStationery.assets, ...cuteThemeStickers.assets, ...recoveredThemeStickers.assets].map(({ id, label, src }) => ({ id, label, src: `${import.meta.env.BASE_URL}${src}` }));

const STICKER_ASSETS: StickerAsset[] = [
  ...THEME_STICKERS,
  { id: 'minimal-20261017-121', label: '심플 두들 웃는 얼굴', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-121.png` },
  { id: 'doodle-20261017-001', label: '두들 잔잔한 미소', src: `${import.meta.env.BASE_URL}stickers/doodle-20261017-001.png` },
  { id: 'doodle-20261017-008', label: '두들 신난 얼굴', src: `${import.meta.env.BASE_URL}stickers/doodle-20261017-008.png` },
  { id: 'minimal-20261017-123', label: '심플 두들 윙크 얼굴', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-123.png` },
  { id: 'doodle-20261017-006', label: '두들 수줍음', src: `${import.meta.env.BASE_URL}stickers/doodle-20261017-006.png` },
  { id: 'minimal-20261017-136', label: '심플 두들 편지', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-136.png` },
  { id: 'doodle-20261017-010', label: '두들 평온한 얼굴', src: `${import.meta.env.BASE_URL}stickers/doodle-20261017-010.png` },
  { id: 'doodle-20261017-003', label: '두들 윙크', src: `${import.meta.env.BASE_URL}stickers/doodle-20261017-003.png` },
  { id: 'doodle-20261017-004', label: '두들 졸린 얼굴', src: `${import.meta.env.BASE_URL}stickers/doodle-20261017-004.png` },
  { id: 'doodle-20261017-005', label: '두들 하품', src: `${import.meta.env.BASE_URL}stickers/doodle-20261017-005.png` },
  { id: 'doodle-20261017-007', label: '두들 깜짝', src: `${import.meta.env.BASE_URL}stickers/doodle-20261017-007.png` },
  { id: 'doodle-20261017-009', label: '두들 생각 중', src: `${import.meta.env.BASE_URL}stickers/doodle-20261017-009.png` },
  { id: 'doodle-20261017-011', label: '두들 시무룩', src: `${import.meta.env.BASE_URL}stickers/doodle-20261017-011.png` },
  { id: 'doodle-20261017-012', label: '두들 눈물 한 방울', src: `${import.meta.env.BASE_URL}stickers/doodle-20261017-012.png` },
  { id: 'doodle-20261017-014', label: '두들 뾰로통', src: `${import.meta.env.BASE_URL}stickers/doodle-20261017-014.png` },
  { id: 'doodle-20261017-015', label: '두들 장난꾸러기', src: `${import.meta.env.BASE_URL}stickers/doodle-20261017-015.png` },
  { id: 'doodle-20261017-017', label: '두들 빙글빙글', src: `${import.meta.env.BASE_URL}stickers/doodle-20261017-017.png` },
  { id: 'doodle-20261017-013', label: '두들 삐죽', src: `${import.meta.env.BASE_URL}stickers/doodle-20261017-013.png` },
  { id: 'doodle-20261017-018', label: '두들 궁금', src: `${import.meta.env.BASE_URL}stickers/doodle-20261017-018.png` },
  { id: 'doodle-20261017-019', label: '두들 결심', src: `${import.meta.env.BASE_URL}stickers/doodle-20261017-019.png` },
  { id: 'doodle-20261017-016', label: '두들 안도', src: `${import.meta.env.BASE_URL}stickers/doodle-20261017-016.png` },
  { id: 'minimal-20261017-124', label: '심플 두들 수줍은 얼굴', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-124.png` },
  { id: 'minimal-20261017-122', label: '심플 두들 졸린 얼굴', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-122.png` },
  { id: 'doodle-20261017-020', label: '두들 하트 얼굴', src: `${import.meta.env.BASE_URL}stickers/doodle-20261017-020.png` },
  { id: 'minimal-20261017-130', label: '심플 두들 눈 달린 하트', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-130.png` },
  { id: 'doodle-20261017-073', label: '두들 주먹밥', src: `${import.meta.env.BASE_URL}stickers/doodle-20261017-073.png` },
  { id: 'doodle-20261017-069', label: '두들 팬케이크', src: `${import.meta.env.BASE_URL}stickers/doodle-20261017-069.png` },
  { id: 'doodle-20261017-070', label: '두들 도넛', src: `${import.meta.env.BASE_URL}stickers/doodle-20261017-070.png` },
  { id: 'doodle-20261017-075', label: '두들 쿠키', src: `${import.meta.env.BASE_URL}stickers/doodle-20261017-075.png` },
  { id: 'doodle-20261017-079', label: '두들 우유팩', src: `${import.meta.env.BASE_URL}stickers/doodle-20261017-079.png` },
  { id: 'doodle-20261017-098', label: '두들 연필', src: `${import.meta.env.BASE_URL}stickers/doodle-20261017-098.png` },
  { id: 'doodle-20261017-100', label: '두들 말풍선', src: `${import.meta.env.BASE_URL}stickers/doodle-20261017-100.png` },
  { id: 'minimal-20261017-185', label: '리본 문구 마스킹 테이프', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-185.png` },
  { id: 'minimal-20261017-187', label: '리본 문구 빈 태그', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-187.png` },
  { id: 'minimal-20261017-188', label: '리본 문구 빈 티켓', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-188.png` },
  { id: 'minimal-20261017-192', label: '리본 문구 연필', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-192.png` },
  { id: 'minimal-20261017-198', label: '리본 문구 가위', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-198.png` },
  { id: 'minimal-20261017-189', label: '리본 문구 메모지', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-189.png` },
  { id: 'pastel-stationery-20261018-026', label: '리본 문구 연한 하늘색 모서리 종이', src: `${import.meta.env.BASE_URL}stickers/pastel-stationery-20261018-026.png` },
  { id: 'stationery-20261017-132', label: '리본 문구 네모 포스트잇', src: `${import.meta.env.BASE_URL}stickers/stationery-20261017-132.png` },
  { id: 'stationery-20261017-118', label: '리본 문구 리본 책갈피', src: `${import.meta.env.BASE_URL}stickers/stationery-20261017-118.png` },
  { id: 'stationery-20261017-173', label: '리본 문구 연필', src: `${import.meta.env.BASE_URL}stickers/stationery-20261017-173.png` },
  { id: 'stationery-20261017-180', label: '리본 문구 붓', src: `${import.meta.env.BASE_URL}stickers/stationery-20261017-180.png` },
  { id: 'stationery-20261017-178', label: '리본 문구 마커', src: `${import.meta.env.BASE_URL}stickers/stationery-20261017-178.png` },
  { id: 'stationery-20261017-175', label: '리본 문구 크레용', src: `${import.meta.env.BASE_URL}stickers/stationery-20261017-175.png` },
  { id: 'stationery-20261017-138', label: '리본 문구 두 칸 티켓', src: `${import.meta.env.BASE_URL}stickers/stationery-20261017-138.png` },
  { id: 'stationery-20261017-195', label: '리본 문구 하트 도장', src: `${import.meta.env.BASE_URL}stickers/stationery-20261017-195.png` },
  { id: 'stationery-20261017-194', label: '리본 문구 잉크병', src: `${import.meta.env.BASE_URL}stickers/stationery-20261017-194.png` },
  { id: 'stationery-20261017-187', label: '리본 문구 압정', src: `${import.meta.env.BASE_URL}stickers/stationery-20261017-187.png` },
  { id: 'stationery-20261017-168', label: '리본 문구 스프링 노트', src: `${import.meta.env.BASE_URL}stickers/stationery-20261017-168.png` },
  { id: 'stationery-20261017-150', label: '리본 문구 하트 우표', src: `${import.meta.env.BASE_URL}stickers/stationery-20261017-150.png` },
  { id: 'stationery-20261017-142', label: '리본 문구 리본 태그', src: `${import.meta.env.BASE_URL}stickers/stationery-20261017-142.png` },
  { id: 'stationery-20261017-145', label: '리본 문구 여행 태그', src: `${import.meta.env.BASE_URL}stickers/stationery-20261017-145.png` },
  { id: 'stationery-20261017-147', label: '리본 문구 인덱스 카드', src: `${import.meta.env.BASE_URL}stickers/stationery-20261017-147.png` },
  { id: 'stationery-20261017-101', label: '리본 문구 클래식 리본', src: `${import.meta.env.BASE_URL}stickers/stationery-20261017-101.png` },
  { id: 'stationery-20261017-121', label: '리본 문구 사선 마스킹 테이프', src: `${import.meta.env.BASE_URL}stickers/stationery-20261017-121.png` },
  { id: 'stationery-20261017-122', label: '리본 문구 체크 마스킹 테이프', src: `${import.meta.env.BASE_URL}stickers/stationery-20261017-122.png` },
  { id: 'stationery-20261017-124', label: '리본 문구 무지 마스킹 테이프', src: `${import.meta.env.BASE_URL}stickers/stationery-20261017-124.png` },
  { id: 'stationery-20261017-148', label: '리본 문구 엽서', src: `${import.meta.env.BASE_URL}stickers/stationery-20261017-148.png` },
  { id: 'minimal-20261017-200', label: '리본 문구 하트 우표', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-200.png` },
  { id: 'stationery-20261017-154', label: '리본 문구 하트 실', src: `${import.meta.env.BASE_URL}stickers/stationery-20261017-154.png` },
  { id: 'pastel-stationery-20261018-004', label: '리본 문구 연한 하늘색 슬림 리본', src: `${import.meta.env.BASE_URL}stickers/pastel-stationery-20261018-004.png` },
  { id: 'pastel-stationery-20261018-031', label: '리본 문구 연한 하늘색 폴라로이드 틀', src: `${import.meta.env.BASE_URL}stickers/pastel-stationery-20261018-031.png` },
  { id: 'pastel-stationery-20261018-011', label: '리본 문구 연한 하늘색 사선 테이프', src: `${import.meta.env.BASE_URL}stickers/pastel-stationery-20261018-011.png` },
  { id: 'pastel-stationery-20261018-012', label: '리본 문구 연한 하늘색 가로줄 테이프', src: `${import.meta.env.BASE_URL}stickers/pastel-stationery-20261018-012.png` },
  { id: 'pastel-stationery-20261018-014', label: '리본 문구 연한 하늘색 무지 테이프', src: `${import.meta.env.BASE_URL}stickers/pastel-stationery-20261018-014.png` },
  { id: 'pastel-stationery-20261018-015', label: '리본 문구 연한 하늘색 격자 테이프', src: `${import.meta.env.BASE_URL}stickers/pastel-stationery-20261018-015.png` },
  { id: 'pastel-stationery-20261018-049', label: '리본 문구 연한 하늘색 선물 상자', src: `${import.meta.env.BASE_URL}stickers/pastel-stationery-20261018-049.png` },
  { id: 'pastel-stationery-20261018-051', label: '리본 문구 민트 기본 리본', src: `${import.meta.env.BASE_URL}stickers/pastel-stationery-20261018-051.png` },
  { id: 'pastel-stationery-20261018-081', label: '리본 문구 민트 폴라로이드 틀', src: `${import.meta.env.BASE_URL}stickers/pastel-stationery-20261018-081.png` },
  { id: 'pastel-stationery-20261018-062', label: '리본 문구 민트 가로줄 테이프', src: `${import.meta.env.BASE_URL}stickers/pastel-stationery-20261018-062.png` },
  { id: 'pastel-stationery-20261018-064', label: '리본 문구 민트 무지 테이프', src: `${import.meta.env.BASE_URL}stickers/pastel-stationery-20261018-064.png` },
  { id: 'pastel-stationery-20261018-065', label: '리본 문구 민트 격자 테이프', src: `${import.meta.env.BASE_URL}stickers/pastel-stationery-20261018-065.png` },
  { id: 'pastel-stationery-20261018-098', label: '리본 문구 민트 편지지', src: `${import.meta.env.BASE_URL}stickers/pastel-stationery-20261018-098.png` },
  { id: 'pastel-stationery-20261018-103', label: '리본 문구 라벤더 둥근 리본', src: `${import.meta.env.BASE_URL}stickers/pastel-stationery-20261018-103.png` },
  { id: 'pastel-stationery-20261018-131', label: '리본 문구 라벤더 폴라로이드 틀', src: `${import.meta.env.BASE_URL}stickers/pastel-stationery-20261018-131.png` },
  { id: 'pastel-stationery-20261018-111', label: '리본 문구 라벤더 사선 테이프', src: `${import.meta.env.BASE_URL}stickers/pastel-stationery-20261018-111.png` },
  { id: 'pastel-stationery-20261018-112', label: '리본 문구 라벤더 가로줄 테이프', src: `${import.meta.env.BASE_URL}stickers/pastel-stationery-20261018-112.png` },
  { id: 'pastel-stationery-20261018-115', label: '리본 문구 라벤더 격자 테이프', src: `${import.meta.env.BASE_URL}stickers/pastel-stationery-20261018-115.png` },
  { id: 'pastel-stationery-20261018-154', label: '리본 문구 버터 옐로 슬림 리본', src: `${import.meta.env.BASE_URL}stickers/pastel-stationery-20261018-154.png` },
  { id: 'pastel-stationery-20261018-181', label: '리본 문구 버터 옐로 폴라로이드 틀', src: `${import.meta.env.BASE_URL}stickers/pastel-stationery-20261018-181.png` },
  { id: 'pastel-stationery-20261018-162', label: '리본 문구 버터 옐로 가로줄 테이프', src: `${import.meta.env.BASE_URL}stickers/pastel-stationery-20261018-162.png` },
  { id: 'pastel-stationery-20261018-164', label: '리본 문구 버터 옐로 무지 테이프', src: `${import.meta.env.BASE_URL}stickers/pastel-stationery-20261018-164.png` },
  { id: 'pastel-stationery-20261018-165', label: '리본 문구 버터 옐로 격자 테이프', src: `${import.meta.env.BASE_URL}stickers/pastel-stationery-20261018-165.png` },
  { id: 'pastel-stationery-20261018-200', label: '리본 문구 버터 옐로 스티커 조각', src: `${import.meta.env.BASE_URL}stickers/pastel-stationery-20261018-200.png` },
  { id: 'minimal-20261017-001', label: '둥근 종이 하트', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-001.png` },
  { id: 'minimal-20261017-003', label: '둥근 종이 다섯잎 꽃', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-003.png` },
  { id: 'minimal-20261017-008', label: '둥근 종이 책', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-008.png` },
  { id: 'minimal-20261017-013', label: '둥근 종이 벙어리장갑', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-013.png` },
  { id: 'minimal-20261017-014', label: '둥근 종이 양말', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-014.png` },
  { id: 'minimal-20261017-019', label: '둥근 종이 풍선', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-019.png` },
  { id: 'minimal-20261017-175', label: '레트로 플랫 카세트', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-175.png` },
  { id: 'minimal-20261017-180', label: '레트로 플랫 여행 가방', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-180.png` },
  { id: 'pop-heart', label: '팝 하트', src: `${import.meta.env.BASE_URL}stickers/pop-heart.png?v=2` },
  { id: 'pop-star', label: '팝 별', src: `${import.meta.env.BASE_URL}stickers/pop-star.png?v=2` },
  { id: 'pop-icecream', label: '팝 아이스크림', src: `${import.meta.env.BASE_URL}stickers/pop-icecream.png` },
  { id: 'pop-balloon', label: '팝 풍선', src: `${import.meta.env.BASE_URL}stickers/pop-balloon.png` },
  { id: 'pop-letter', label: '팝 편지', src: `${import.meta.env.BASE_URL}stickers/pop-letter.png` },
  { id: 'pop-eyes', label: '팝 눈알', src: `${import.meta.env.BASE_URL}stickers/pop-eyes.png` },
  { id: 'minimal-20261017-061', label: '미니 픽셀 하트', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-061.png` },
  { id: 'pixel-star', label: '픽셀 별', src: `${import.meta.env.BASE_URL}stickers/pixel-star.png?v=2` },
  { id: 'pixel-game', label: '픽셀 게임기', src: `${import.meta.env.BASE_URL}stickers/pixel-game.png` },
  { id: 'minimal-20261017-062', label: '미니 픽셀 별', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-062.png` },
  { id: 'pixel-heart', label: '픽셀 하트', src: `${import.meta.env.BASE_URL}stickers/pixel-heart.png?v=2` },
  { id: 'minimal-20261017-064', label: '미니 픽셀 구름', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-064.png` },
  { id: 'pixel-bubble', label: '픽셀 말풍선', src: `${import.meta.env.BASE_URL}stickers/pixel-bubble.png` },
  { id: 'pixel-cloud', label: '픽셀 구름', src: `${import.meta.env.BASE_URL}stickers/pixel-cloud.png` },
  { id: 'pixel-cherries', label: '픽셀 체리', src: `${import.meta.env.BASE_URL}stickers/pixel-cherries.png` },
  { id: 'minimal-20261017-066', label: '미니 픽셀 클로버', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-066.png` },
  { id: 'pixel-eyes', label: '픽셀 눈알', src: `${import.meta.env.BASE_URL}stickers/pixel-eyes.png?v=2` },
  { id: 'minimal-20261017-077', label: '미니 픽셀 웃는 얼굴', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-077.png` },
  { id: 'minimal-20261017-075', label: '미니 픽셀 마우스 화살표', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-075.png` },
  { id: 'minimal-20261017-076', label: '미니 픽셀 손가락 포인터', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-076.png` },
  { id: 'minimal-20261017-078', label: '미니 픽셀 유령', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-078.png` },
  { id: 'minimal-20261017-079', label: '미니 픽셀 고양이 얼굴', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-079.png` },
  { id: 'minimal-20261017-080', label: '미니 픽셀 말풍선', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-080.png` },
  { id: 'rainbow', label: '파스텔 무지개', src: `${import.meta.env.BASE_URL}stickers/rainbow.png` },
  { id: 'painted-cat', label: '페인팅 고양이', src: `${import.meta.env.BASE_URL}stickers/painted-cat.png` },
  { id: 'painted-dog', label: '페인팅 강아지', src: `${import.meta.env.BASE_URL}stickers/painted-dog.png` },
  { id: 'painted-bunny', label: '페인팅 토끼', src: `${import.meta.env.BASE_URL}stickers/painted-bunny.png` },
  { id: 'painted-leaf', label: '페인팅 나뭇잎', src: `${import.meta.env.BASE_URL}stickers/painted-leaf.png` },
  { id: 'painted-pretzel', label: '페인팅 프레첼', src: `${import.meta.env.BASE_URL}stickers/painted-pretzel.png` },
  { id: 'crayon-pudding', label: '크레용 푸딩', src: `${import.meta.env.BASE_URL}stickers/crayon-pudding.png` },
  { id: 'crayon-coffee', label: '크레용 커피잔', src: `${import.meta.env.BASE_URL}stickers/crayon-coffee.png` },
  { id: 'crayon-croissant', label: '크레용 크루아상', src: `${import.meta.env.BASE_URL}stickers/crayon-croissant.png` },
  { id: 'minimal-20261017-084', label: '밀키 클레이 토끼 얼굴', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-084.png` },
  { id: 'minimal-20261017-086', label: '밀키 클레이 오리', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-086.png` },
  { id: 'minimal-20261017-091', label: '밀키 클레이 하트', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-091.png` },
  { id: 'minimal-20261017-092', label: '밀키 클레이 별', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-092.png` },
  { id: 'minimal-20261017-097', label: '밀키 클레이 베이글', src: `${import.meta.env.BASE_URL}stickers/minimal-20261017-097.png` },
  { id: 'jelly-heart', label: '젤리 하트', src: `${import.meta.env.BASE_URL}stickers/jelly-heart.png` },
  { id: 'jelly-star', label: '젤리 별', src: `${import.meta.env.BASE_URL}stickers/jelly-star.png` },
  { id: 'jelly-bean', label: '젤리빈', src: `${import.meta.env.BASE_URL}stickers/jelly-bean.png` },
  { id: 'jelly-bear', label: '젤리 곰', src: `${import.meta.env.BASE_URL}stickers/jelly-bear.png` },
  { id: 'chrome-heart', label: '크롬 하트', src: `${import.meta.env.BASE_URL}stickers/chrome-heart.png` },
  { id: 'chrome-star', label: '크롬 별', src: `${import.meta.env.BASE_URL}stickers/chrome-star.png` },
  { id: 'chrome-bolt', label: '크롬 번개', src: `${import.meta.env.BASE_URL}stickers/chrome-bolt.png` },
  { id: 'pop-bubble', label: '팝 말풍선', src: `${import.meta.env.BASE_URL}stickers/pop-bubble.png` },
  { id: 'paper-heart', label: '콜라주 하트', src: `${import.meta.env.BASE_URL}stickers/paper-heart.png` },
  { id: 'paper-star', label: '콜라주 별', src: `${import.meta.env.BASE_URL}stickers/paper-star.png` },
  { id: 'paper-umbrella', label: '콜라주 우산', src: `${import.meta.env.BASE_URL}stickers/paper-umbrella.png` },
  { id: 'paper-headphones', label: '콜라주 헤드폰', src: `${import.meta.env.BASE_URL}stickers/paper-headphones.png` },
  { id: 'paper-book', label: '콜라주 책', src: `${import.meta.env.BASE_URL}stickers/paper-book.png` },
  { id: 'paper-plane', label: '콜라주 종이비행기', src: `${import.meta.env.BASE_URL}stickers/paper-plane.png` },
  { id: 'paper-cake', label: '콜라주 케이크', src: `${import.meta.env.BASE_URL}stickers/paper-cake.png` },
  { id: 'paper-donut', label: '콜라주 도넛', src: `${import.meta.env.BASE_URL}stickers/paper-donut.png` },
  { id: 'paper-clover-layered', label: '콜라주 네잎클로버', src: `${import.meta.env.BASE_URL}stickers/paper-clover-layered.png` },
  { id: 'paper-cloud-layered', label: '콜라주 겹구름', src: `${import.meta.env.BASE_URL}stickers/paper-cloud-layered.png` },
  { id: 'paper-plane-layered', label: '콜라주 접힌 비행기', src: `${import.meta.env.BASE_URL}stickers/paper-plane-layered.png` },
  { id: 'paper-map', label: '콜라주 접힌 지도', src: `${import.meta.env.BASE_URL}stickers/paper-map.png` },
  { id: 'pop-letter-pink', label: '팝 핑크 편지', src: `${import.meta.env.BASE_URL}stickers/pop-letter-pink.png` },
  { id: 'pop-ticket', label: '팝 티켓', src: `${import.meta.env.BASE_URL}stickers/pop-ticket.png` },
  { id: 'pop-phone', label: '팝 전화기', src: `${import.meta.env.BASE_URL}stickers/pop-phone.png` },
  { id: 'pixel-sparkle', label: '픽셀 반짝임', src: `${import.meta.env.BASE_URL}stickers/pixel-sparkle.png` },
  { id: 'pixel-moon', label: '픽셀 달', src: `${import.meta.env.BASE_URL}stickers/pixel-moon.png` },
  { id: 'pixel-planet', label: '픽셀 행성', src: `${import.meta.env.BASE_URL}stickers/pixel-planet.png` },
  { id: 'pixel-lemonade', label: '픽셀 레모네이드', src: `${import.meta.env.BASE_URL}stickers/pixel-lemonade.png` },
  { id: 'pixel-clover', label: '픽셀 네잎클로버', src: `${import.meta.env.BASE_URL}stickers/pixel-clover.png?v=2` },
  { id: 'heart', label: '코랄 하트', src: `${import.meta.env.BASE_URL}stickers/heart.png` },
  { id: 'star', label: '골드 별', src: `${import.meta.env.BASE_URL}stickers/star.png` },
  { id: 'flower', label: '라일락 꽃', src: `${import.meta.env.BASE_URL}stickers/flower.png` },
  { id: 'clover', label: '초록 클로버', src: `${import.meta.env.BASE_URL}stickers/clover.png` },
  { id: 'cherries', label: '빨간 체리', src: `${import.meta.env.BASE_URL}stickers/cherries.png` },
  { id: 'planet', label: '보라 행성', src: `${import.meta.env.BASE_URL}stickers/planet.png` },
  { id: 'drink', label: '피치 음료', src: `${import.meta.env.BASE_URL}stickers/drink.png` },
  { id: 'painted-drink-fruit', label: '페인팅 과일 음료', src: `${import.meta.env.BASE_URL}stickers/painted-drink-fruit.png` },
  { id: 'crayon-heart', label: '크레용 하트', src: `${import.meta.env.BASE_URL}stickers/crayon-heart.png` },
  { id: 'crayon-peach', label: '크레용 복숭아', src: `${import.meta.env.BASE_URL}stickers/crayon-peach.png` },
  { id: 'crayon-envelope', label: '크레용 봉투', src: `${import.meta.env.BASE_URL}stickers/crayon-envelope.png` },
  { id: 'crayon-tulip', label: '크레용 튤립', src: `${import.meta.env.BASE_URL}stickers/crayon-tulip.png` },
  { id: 'jelly-peach', label: '젤리 복숭아', src: `${import.meta.env.BASE_URL}stickers/jelly-peach.png` },
  { id: 'jelly-lemon', label: '젤리 레몬', src: `${import.meta.env.BASE_URL}stickers/jelly-lemon.png` },
  { id: 'jelly-candy', label: '젤리 사탕', src: `${import.meta.env.BASE_URL}stickers/jelly-candy.png` },
];

// Keep retired assets readable for decorations that were already saved.
const RETIRED_STICKER_IDS = new Set([
  'paper-heart',
  'paper-star',
  'paper-headphones',
  'paper-book',
  'paper-plane',
  'paper-donut',
  'paper-clover-layered',
  'paper-cloud-layered',
  'paper-plane-layered',
  'pop-ticket',
  'pixel-lemonade',
  'pixel-clover',
  'heart',
  'clover',
  'drink',
  'crayon-heart',
  'crayon-peach',
  'paper-umbrella',
  'paper-cake',
  'paper-map',
  'pop-letter-pink',
  'pop-phone',
  'pixel-sparkle',
  'pixel-moon',
  'pixel-planet',
  'star',
  'flower',
  'cherries',
  'planet',
  'painted-drink-fruit',
  'crayon-envelope',
  'crayon-tulip',
  'jelly-peach',
  'jelly-lemon',
  'jelly-candy',
  "minimal-20261017-121",
  "doodle-20261017-003",
  "doodle-20261017-004",
  "doodle-20261017-016",
  "doodle-20261017-013",
  "minimal-20261017-136",
  "minimal-20261017-188",
  "minimal-20261017-185",
  "minimal-20261017-187",
  "stationery-20261017-118",
  "stationery-20261017-150",
  "stationery-20261017-138",
  "minimal-20261017-175",
  "pop-heart",
  "pop-star",
  "pop-icecream",
  "pop-balloon",
  "pop-letter",
  "pixel-star",
  "pixel-bubble",
  "pixel-game",
  "rainbow",
  "painted-dog",
  "jelly-star",
  "pop-bubble",
]);

export const STICKERS: StickerAsset[] = STICKER_ASSETS.filter((sticker) => !/^theme-\d{8}-/.test(sticker.id) && !RETIRED_STICKER_IDS.has(sticker.id));

export const EDITOR_STICKERS: StickerAsset[] = [...THEME_STICKERS, ...STICKERS];

export const getSticker = (id: string) => STICKER_ASSETS.find((sticker) => sticker.id === id);

export const PEN_TOOLS: { tool: PenTool; label: string }[] = [
  { tool: 'pen', label: '일반펜' },
  { tool: 'crayon', label: '크레용' },
  { tool: 'highlighter', label: '형광펜' },
  { tool: 'neon', label: '네온펜' },
  { tool: 'eraser', label: '지우개' },
];

/** Always-there colours; anything else comes from the palette. */
export const BASE_COLORS: { color: InkColor; label: string }[] = [
  { color: 'ink-black', label: '검정' },
  { color: 'ink-white', label: '흰색' },
  { color: 'accent', label: '테마 색' },
];

/**
 * The pen's colours: black and the theme's (no white since 2026-10-21 — text
 * keeps it), then five of the pin category palette (2026-10-20, 핑크 · 빨강 ·
 * 노랑 · 보라 · 초록 — `--pin-5/2/7/3/6`).
 */
export const PEN_COLORS: { color: InkColor; label: string }[] = [
  ...BASE_COLORS.filter((c) => c.color !== 'ink-white'),
  { color: 'pin-5', label: '핑크' },
  { color: 'pin-2', label: '빨강' },
  { color: 'pin-7', label: '노랑' },
  { color: 'pin-3', label: '보라' },
  { color: 'pin-6', label: '초록' },
];

export const DEFAULT_PEN: PenSettings = { tool: 'pen', color: 'ink-black', width: 'medium' };

/** Every named colour a stroke or a text box may carry (old white strokes too). */
export const isNamedInk = (color: InkColor): boolean => BASE_COLORS.some((c) => c.color === color) || PEN_COLORS.some((c) => c.color === color);

export const isCustomColor = (color: InkColor): boolean => /^#[0-9a-f]{6}$/i.test(color);

/** CSS for an ink colour: tokens by variable, palette picks as they are. */
export const inkCss = (color: InkColor): string => (isCustomColor(color) ? color : `var(--${color})`);

/** Stroke widths as fractions of the box width (~3 / 5 / 10px on a phone). */
export const PEN_WIDTHS: Record<PenWidth, number> = { thin: 0.009, medium: 0.016, thick: 0.03 };

/** A crayon line is a little wider than a pen's, and grainy (see DecorLayer / shareImage). */
export const CRAYON_SCALE = 1.35;

export const STICKER_SIZE = 0.26;
/** How small and big a pinch can make a sticker (box fractions). */
export const STICKER_MIN = 0.05;
export const STICKER_MAX = 0.6;

export interface StickerPose {
  x: number;
  y: number;
  size: number;
  rotate: number;
}

type Pt = { x: number; y: number };

/**
 * A sticker's pose under one or two fingers, from where the gesture (re)started:
 * one finger moves it; two move it by their midpoint, scale it by their spread
 * and turn it by their angle. Finger positions are in pixels, `boxPx` is the
 * box's width in pixels and `boxHeightPx` its height, when it isn't square
 * (positions are box fractions).
 */
export function stickerGesture(
  base: StickerPose,
  from: Pt[],
  to: Pt[],
  boxPx: number,
  limits: { min: number; max: number; free?: boolean } = { min: STICKER_MIN, max: STICKER_MAX },
  boxHeightPx = boxPx,
): StickerPose {
  // Free: the piece may be dragged off the box (a drop there puts it back,
  // see dropOutcome); still kept within a box's width of it.
  const pos = limits.free ? (v: number) => Math.min(2, Math.max(-1, v)) : clamp01;
  if (from.length === 1 || to.length === 1) {
    return { ...base, x: pos(base.x + (to[0].x - from[0].x) / boxPx), y: pos(base.y + (to[0].y - from[0].y) / boxHeightPx) };
  }
  const mid = (a: Pt[]) => ({ x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2 });
  const spread = (a: Pt[]) => Math.hypot(a[1].x - a[0].x, a[1].y - a[0].y);
  const angle = (a: Pt[]) => (Math.atan2(a[1].y - a[0].y, a[1].x - a[0].x) * 180) / Math.PI;
  const m0 = mid(from);
  const m1 = mid(to);
  const scale = spread(to) / Math.max(1, spread(from));
  let turn = base.rotate + angle(to) - angle(from);
  turn = ((turn % 360) + 540) % 360 - 180; // keep it in -180..180
  return {
    x: pos(base.x + (m1.x - m0.x) / boxPx),
    y: pos(base.y + (m1.y - m0.y) / boxHeightPx),
    size: Math.min(limits.max, Math.max(limits.min, base.size * scale)),
    rotate: turn,
  };
}

type Rect = { left: number; top: number; right: number; bottom: number };

/**
 * Where a dragged sticker or text box lands, by where the finger lets go:
 * on the trash (deleted), outside the drawing box or inside it (either way
 * it's kept, its centre brought onto the box). The trash is checked first.
 * `slop` widens the trash a little: fingers cover what they aim at.
 */
export function dropOutcome(at: Pt, box: Rect, trash: Rect | null, slop = 12): 'trash' | 'outside' | 'inside' {
  const within = (r: Rect, pad: number) => at.x >= r.left - pad && at.x <= r.right + pad && at.y >= r.top - pad && at.y <= r.bottom + pad;
  if (trash && within(trash, slop)) return 'trash';
  return within(box, 0) ? 'inside' : 'outside';
}

/** The eraser is wider than the pen at the same setting (fingers are blunt). */
export const ERASER_SCALE = 2.5;

export const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/**
 * Adds a point to a stroke unless it's closer than `minStep` (box fractions)
 * to the last one: fingers report many tiny moves, and dropping them keeps
 * strokes light without changing how they look.
 */
export function extendStroke(points: [number, number][], x: number, y: number, minStep = 0.004): [number, number][] {
  const p: [number, number] = [clamp01(x), clamp01(y)];
  const last = points[points.length - 1];
  if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < minStep) return points;
  return [...points, p];
}

/** Colour themes for the whole app (tokens in styles.css under :root[data-theme=…]). */
export type ThemeId =
  | 'default' | 'banana' | 'sky' | 'matcha' | 'choco' | 'strawberry' | 'mint' | 'custard' | 'yellow' | 'lovely' | 'love' | 'lavender'
  | 'tangerine' | 'ocean' | 'midnight' | 'plum' | 'wine' | 'cocoa' | 'sage'
  | 'y2k' | 'mono';

/** In the 테마 sheet's order. (밤 is gone: a day saved in it reads as the default.)
 *  The default theme is 바나나 (2026-11-11): the app's own banana-milk colours.
 *  Its id stays 'default' so days saved in it keep opening in it; the old
 *  기본 (the travel theme's blue) is gone with it. 말차 leads the list, as the
 *  app's default (설정 → 디스플레이), then 바나나 and 초코 (2026-11-11). */
export const THEMES: { id: ThemeId; label: string }[] = [
  { id: 'matcha', label: '말차' },
  { id: 'banana', label: '바나나' },
  { id: 'choco', label: '초코' },
  { id: 'strawberry', label: '딸기' },
  { id: 'sky', label: '하늘' },
  { id: 'mint', label: '민트' },
  { id: 'custard', label: '커스터드' },
  { id: 'yellow', label: '노랑' },
  { id: 'lovely', label: '러블리' },
  { id: 'love', label: '러브' },
  { id: 'lavender', label: '라벤더' },
  { id: 'tangerine', label: '귤' },
  { id: 'ocean', label: '오션' },
  { id: 'midnight', label: '미드나잇' },
  { id: 'plum', label: '플럼' },
  { id: 'wine', label: '와인' },
  { id: 'cocoa', label: '코코아' },
  { id: 'sage', label: '세이지' },
  { id: 'y2k', label: 'Y2K' },
  { id: 'mono', label: '모노' },
];

/** The four app themes (말차·바나나·초코·딸기) — the only ones a group's own cover colour (its maker's, or a member's MY COVER) picks from. */
export const APP_COVER_THEMES = THEMES.slice(0, 4);

/**
 * The app theme now showing (디스플레이), as a cover colour: what a cover's
 * colour row starts on, so there's no "none picked" (2026-12-04). Read off
 * <html data-theme> (useAppTheme), where 바나나 is no attribute at all.
 */
export function appCoverTheme(): ThemeId {
  const shown = typeof document === 'undefined' ? undefined : document.documentElement.dataset.theme;
  return APP_COVER_THEMES.find((t) => t.id === shown)?.id ?? 'banana';
}

/** Background patterns (꾸미기); some drift slowly on screen, the share image is a still. */
export type PatternId =
  | 'none' | 'notes' | 'grid' | 'stripes' | 'waves' | 'check' | 'checker' | 'night'
  | 'dots' | 'polka' | 'clouds' | 'drops' | 'hearts' | 'stars' | 'snow' | 'flowers';

export const PATTERNS: { id: PatternId; label: string }[] = [
  { id: 'none', label: '없음' },
  { id: 'notes', label: '노트' },
  { id: 'grid', label: '모눈' },
  { id: 'stripes', label: '사선' },
  { id: 'waves', label: '물결' },
  { id: 'check', label: '체크무늬' },
  { id: 'checker', label: '체크보드' },
  { id: 'night', label: '밤하늘' },
  { id: 'dots', label: '도트' },
  { id: 'polka', label: '물방울' },
  { id: 'clouds', label: '구름' },
  { id: 'drops', label: '빗방울' },
  { id: 'hearts', label: '하트' },
  { id: 'stars', label: '별' },
  { id: 'snow', label: '눈' },
  { id: 'flowers', label: '꽃' },
];

export const isPatternId = (value: unknown): value is PatternId => PATTERNS.some((p) => p.id === value);

/**
 * A calendar day's theme tints only its land and pings (2026-11-11): the class that
 * does it (styles.css .day-tint--<id>), or none when the day follows the app's theme.
 */
export function dayTintClass(theme: ThemeId | undefined): string {
  return theme && theme !== 'default' ? `day-tint day-tint--${theme}` : '';
}

/**
 * A day's own colour for its background pattern (꾸미기), the same accent its
 * land and pings tint to (`--swatch-<id>-accent`, `.day-tint`): undefined
 * follows the app's theme, as `.day-pattern__mark`/`__line` already do.
 */
export function dayPatternAccent(theme: ThemeId | undefined): string | undefined {
  return theme && theme !== 'default' ? `var(--swatch-${theme}-accent)` : undefined;
}

export const isThemeId = (value: unknown): value is ThemeId => THEMES.some((t) => t.id === value);

// ----- Colour codes for the palette -----

/** '#abc', 'abcdef', ' #ABCDEF ' → '#abcdef'; anything else → null. */
export function normalizeHex(input: string): string | null {
  const v = input.trim().replace(/^#/, '').toLowerCase();
  if (/^[0-9a-f]{6}$/.test(v)) return `#${v}`;
  if (/^[0-9a-f]{3}$/.test(v)) return `#${[...v].map((c) => c + c).join('')}`;
  return null;
}

/**
 * The colour wheel is HSV: hue around the circle, saturation from the white
 * centre out to the rim, value from the brightness slider. Hue in degrees,
 * saturation and value 0..1 → '#rrggbb'.
 */
export function hsvToHex(h: number, s: number, v: number): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  const to = (x: number) => Math.round(x * 255).toString(16).padStart(2, '0');
  return `#${to(f(5))}${to(f(3))}${to(f(1))}`;
}

/** '#rrggbb' → hue (degrees), saturation and value (0..1), to put the wheel's marker back. */
export function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((x) => x / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const h = d === 0 ? 0 : max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: max === 0 ? 0 : d / max, v: max };
}

// ----- Undo / redo -----

/** What undo and redo step through: the drawing, not the theme. */
export type DecorSnapshot = Pick<DayDecor, 'stickers' | 'strokes' | 'texts'>;

export interface DecorHistory {
  past: DecorSnapshot[];
  future: DecorSnapshot[];
}

export const EMPTY_HISTORY: DecorHistory = { past: [], future: [] };

const HISTORY_LIMIT = 60;

// texts always as a key (even undefined), so restoring a snapshot from before any text clears them.
const snap = (d: DayDecor): DecorSnapshot => ({ stickers: d.stickers, strokes: d.strokes, texts: d.texts });

/** A new change (a stroke, a sticker, a text box, clearing all): remember before, and forget anything undone. */
export const recordChange = (h: DecorHistory, before: DayDecor): DecorHistory => ({
  past: [...h.past, snap(before)].slice(-HISTORY_LIMIT),
  future: [],
});

/**
 * Steps back. With nothing remembered (the day was drawn on before a reload)
 * it still takes back the last stroke, as undo always has.
 */
export function undoDecor(h: DecorHistory, now: DayDecor): { history: DecorHistory; decor: DayDecor } | null {
  const prev = h.past[h.past.length - 1];
  if (prev) return { history: { past: h.past.slice(0, -1), future: [...h.future, snap(now)] }, decor: { ...now, ...prev } };
  if (!now.strokes.length) return null;
  return { history: { past: [], future: [...h.future, snap(now)] }, decor: { ...now, strokes: now.strokes.slice(0, -1) } };
}

export function redoDecor(h: DecorHistory, now: DayDecor): { history: DecorHistory; decor: DayDecor } | null {
  const next = h.future[h.future.length - 1];
  if (!next) return null;
  return { history: { past: [...h.past, snap(now)], future: h.future.slice(0, -1) }, decor: { ...now, ...next } };
}

export const canUndo = (h: DecorHistory, now: DayDecor): boolean => h.past.length > 0 || now.strokes.length > 0;
