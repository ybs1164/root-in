import { useEffect, useMemo, useState } from 'react';
import type { AdminArea } from '../domain/adminAreas';
import type { StoredPing } from '../domain/dayPings';
import type { MapViewport } from '../domain/districtMap';
import { shortSggName, shortSidoName, type MapStage } from '../domain/mapStage';
import type { MapSpot } from '../domain/mapSpots';
import { heatByArea, pingSpots, pingsByArea, placeStageMarks, type StageMark } from '../domain/stageMarks';
import { areaService } from './useMapStage';

/**
 * A, B and C's pieces (every 시도, the 시군구 of one, the 읍면동 of one)
 * shaded by my pings in them; A and B's with their names and my pings' kind
 * stickers on them (A: as many as each 시도's land holds), C's with their names; on C and D my pings are stickers right
 * where they were taken (2026-12-10). `spots`: my places (pings and pins as
 * one, `mapSpots`) the stickers stand for; null draws none (a route is out).
 * Placed once per stage and zoom: a drag moves the map, not the marks on it.
 */
export function useStageMarks(stage: MapStage, pings: StoredPing[], spots: MapSpot[] | null, viewport: MapViewport | null): {
  heat: Record<string, number> | undefined;
  marks: StageMark[];
} {
  const key = stage.level === 'nation' ? 'nation' : stage.level === 'sido' ? `sido:${stage.code}`
    : stage.level === 'sgg' && stage.code ? `sgg:${stage.code}`
    : stage.level === 'dong' ? `dong:${stage.sgg.code}:${stage.code}` : null;
  const namesOnly = key?.startsWith('sgg:') ?? false;
  // D: no names (the title says it), only my pings' stickers.
  const spotsOnly = key?.startsWith('dong:') ?? false;
  const [areas, setAreas] = useState<{ key: string; list: AdminArea[] } | null>(null);
  useEffect(() => {
    if (!key) return;
    let live = true;
    const load = key === 'nation' ? areaService().sidoList()
      : key.startsWith('sido:') ? areaService().sggList(key.slice(5))
      : key.startsWith('sgg:') ? areaService().dongList(key.slice(4))
      : areaService().dongList(key.split(':')[1]).then((list) => list.filter((a) => a.code === key.split(':')[2]));
    void load.then((list) => {
      if (live) setAreas({ key, list });
    });
    return () => {
      live = false;
    };
  }, [key]);
  const list = key && areas?.key === key ? areas.list : null;
  const counted = useMemo(() => (list ? pingsByArea(list, pings) : null), [list, pings]);
  // C shades its 읍면동 by my pings too, but shows only their names on them.
  const by = useMemo(() => (list ? pingsByArea(list, namesOnly ? [] : (spots ?? [])) : null), [list, namesOnly, spots]);
  // C and D: every place of mine, the ones just outside the area too.
  const here = useMemo(() => (spots && (namesOnly || spotsOnly) ? pingSpots(spots, true) : []), [spots, namesOnly, spotsOnly]);
  const heat = useMemo(() => (counted ? heatByArea(counted) : undefined), [counted]);
  // The zoom (pixels per degree), rounded: a drag keeps it.
  const scale = viewport ? Math.round(Math.log2(viewport.widthPx / (viewport.bounds.east - viewport.bounds.west)) * 8) : null;
  const marks = useMemo(() => {
    // (The same array while D zooms: its markers stay, the map only moves them.)
    if (spotsOnly || !list || !by || !counted || !viewport) return here;
    const sido = key?.startsWith('sido:') ?? false;
    const laid = placeStageMarks(list, by, viewport, key === 'nation' ? shortSidoName : sido ? shortSggName : (name) => name, sido);
    // C (2026-12-11): a 읍면동 with my places in it goes without its name — the places' names say enough.
    const names = namesOnly ? laid.filter((m) => !(m.kind === 'name' && counted.get(m.key.slice(5))?.length)) : laid;
    return [...names, ...here];
    // Not on every viewport: only when the zoom changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, by, counted, here, spotsOnly, spotsOnly ? null : scale, key]);
  return { heat: key ? heat : undefined, marks: key ? marks : [] };
}
