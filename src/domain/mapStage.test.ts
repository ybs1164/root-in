import { describe, expect, it } from 'vitest';
import {
  FLOOR_SLACK, NATION_BBOX, heatLevel, areaStageOf, fitBboxOf, fitMpp, fitViewport, settleAction, shortSggName, shortSidoName, stageTitle, zoomStep,
  type MapStage,
} from './mapStage';
import { metersPerPixel, type MapViewport } from './districtMap';

const view = (center: [number, number], halfDeg: number, widthPx = 375): MapViewport => ({
  bounds: { west: center[0] - halfDeg, east: center[0] + halfDeg, south: center[1] - halfDeg, north: center[1] + halfDeg },
  widthPx,
});

const sido: MapStage = { level: 'sido', code: '11', name: '서울특별시', bbox: { west: 126.76, east: 127.18, south: 37.41, north: 37.7 } };

describe('map stage names', () => {
  it('shortens 시도 names', () => {
    expect(shortSidoName('서울특별시')).toBe('서울');
    expect(shortSidoName('경상북도')).toBe('경북');
    expect(shortSidoName('충청남도')).toBe('충남');
    expect(shortSidoName('경기도')).toBe('경기');
    expect(shortSidoName('강원특별자치도')).toBe('강원');
    expect(shortSidoName('전북특별자치도')).toBe('전북');
    expect(shortSidoName('세종특별자치시')).toBe('세종');
    expect(shortSidoName('부산광역시')).toBe('부산');
    expect(shortSidoName('전남광주통합특별시')).toBe('전남광주');
  });

  it('spaces a 시 and its 구', () => {
    expect(shortSggName('수원시영통구')).toBe('수원시 영통구');
    expect(shortSggName('강남구')).toBe('강남구');
    expect(shortSggName('평택시')).toBe('평택시');
  });

  it('titles each step', () => {
    expect(stageTitle({ level: 'nation' })).toBe('전국');
    expect(stageTitle(sido)).toBe('서울');
    expect(stageTitle({ level: 'sgg', code: '1', name: '강남구', bbox: null, floorMpp: null })).toBe('강남구');
  });

  it('tells the area worker what to split', () => {
    expect(areaStageOf({ level: 'nation' })).toEqual({ level: 'nation' });
    expect(areaStageOf(sido)).toEqual({ level: 'sido', code: '11' });
  });
});

describe('fitMpp', () => {
  it('is the scale that fits the box in the padded screen', () => {
    const box = { width: 375, height: 812, padding: { top: 140, right: 40, bottom: 150, left: 40 } };
    const mpp = fitMpp(NATION_BBOX, box);
    // About 350km of width over 295px, or 610km of height over 522px.
    expect(mpp).toBeGreaterThan(1000);
    expect(mpp).toBeLessThan(1300);
  });
});

describe('fitViewport', () => {
  it('lands the box in the padded part of the screen, touching it on one side', () => {
    const box = { width: 375, height: 812, padding: { top: 140, right: 40, bottom: 150, left: 40 } };
    const { bounds, widthPx } = fitViewport(NATION_BBOX, box);
    expect(widthPx).toBe(375);
    const pxPerDeg = 375 / (bounds.east - bounds.west);
    const left = (NATION_BBOX.west - bounds.west) * pxPerDeg;
    const right = (bounds.east - NATION_BBOX.east) * pxPerDeg;
    // The width is the tight side on a phone: the country touches the side padding, both sides.
    expect(left).toBeCloseTo(40, 5);
    expect(right).toBeCloseTo(40, 5);
    expect(bounds.north).toBeGreaterThan(NATION_BBOX.north);
    expect(bounds.south).toBeLessThan(NATION_BBOX.south);
  });
});

describe('settleAction', () => {
  it('leaves C for B once zoomed out past its floor', () => {
    const v = view([127, 37.5], 0.05);
    const floor = metersPerPixel(v) / (FLOOR_SLACK + 0.1);
    const c: MapStage = { level: 'sgg', code: '1', name: '강남구', bbox: null, floorMpp: floor };
    expect(settleAction(c, v, null).kind).toBe('toSido');
    expect(settleAction({ ...c, floorMpp: metersPerPixel(v) }, v, null).kind).toBe('refocusSgg');
  });

  it('sends D back to its 시군구 once zoomed out past its floor', () => {
    const v = view([127, 37.5], 0.01);
    const sgg = { code: '1', name: '강남구', bbox: sido.bbox };
    const d: MapStage = { level: 'dong', code: '1-1', name: '역삼1동', bbox: sido.bbox, floorMpp: metersPerPixel(v) / 2, sgg };
    expect(settleAction(d, v, null)).toEqual({ kind: 'outToSgg' });
    expect(settleAction({ ...d, floorMpp: metersPerPixel(v) }, v, null).kind).toBe('none');
    expect(stageTitle(d)).toBe('역삼1동');
    expect(areaStageOf(d)).toEqual({ level: 'dong', sgg: '1', code: '1-1' });
  });

  it('lets B rest where it was dragged, under the 시도 in the middle', () => {
    const v = view([127, 37.5], 0.3);
    const mpp = metersPerPixel(v);
    expect(settleAction(sido, v, { center: [126.9, 37.5], mpp })).toEqual({ kind: 'refocusSido', at: [127, 37.5] });
    expect(settleAction({ level: 'nation' }, v, { center: [126.9, 37.5], mpp }).kind).toBe('none');
  });

  it('counts the app zooming A or B in to a place as C', () => {
    const v = view([127, 37.5], 0.02);
    expect(settleAction({ level: 'nation' }, v, { center: [127.5, 36], mpp: 1200 }).kind).toBe('toSgg');
  });
});

describe('heatLevel', () => {
  it('shades against the most pinged piece: none, then thirds of it', () => {
    expect([0, 1, 3, 4, 6, 7, 9].map((n) => heatLevel(n, 9))).toEqual([0, 1, 1, 2, 2, 3, 3]);
    expect(heatLevel(2, 2)).toBe(3);
    expect(heatLevel(0, 0)).toBe(0);
  });
});

describe('zoomStep', () => {
  it('steps between A, B, C and D', () => {
    expect(zoomStep({ level: 'nation' }, 'in')).toBe('toSido');
    expect(zoomStep({ level: 'nation' }, 'out')).toBeNull();
    expect(zoomStep(sido, 'in')).toBe('toSgg');
    expect(zoomStep(sido, 'out')).toBe('toNation');
    const sgg: MapStage = { level: 'sgg', code: '11110', name: '종로구', bbox: sido.bbox, floorMpp: 1 };
    expect(zoomStep(sgg, 'in')).toBe('toDong');
    expect(zoomStep(sgg, 'out')).toBe('toSido');
  });
});

describe('fitBboxOf', () => {
  const square = (x: number, y: number, d: number): [number, number][] => [[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]];
  it('leaves far islands out of the box an area is fitted to, keeps near ones', () => {
    const area = {
      code: '47', name: '경상북도', bbox: { west: 128, east: 131.9, south: 35.5, north: 37.6 },
      polygons: [[square(128, 35.5, 1.6)], [square(130.8, 37.4, 0.1)], [square(129.65, 36, 0.05)]],
    };
    const box = fitBboxOf(area);
    expect(box.east).toBeCloseTo(129.7);
    expect(box.west).toBe(128);
  });
});
