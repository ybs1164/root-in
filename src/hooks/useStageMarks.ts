import { useEffect, useMemo, useState } from 'react';
import type { AdminArea } from '../domain/adminAreas';
import type { StoredPing } from '../domain/dayPings';
import type { MapViewport } from '../domain/districtMap';
import { shortSggName, shortSidoName, type MapStage } from '../domain/mapStage';
import { heatByArea, pingsByArea, placeStageMarks, type StageMark } from '../domain/stageMarks';
import { areaService } from './useMapStage';

/**
 * A and B's pieces (every 시도, or the 시군구 of one) shaded by my pings in
 * them, with their names and newest pings laid on them; C's 읍면동 get
 * their names only (2026-12-09 — the pins are already on the map there).
 * Placed once per stage and zoom: a drag moves the map, not the marks on it.
 */
export function useStageMarks(stage: MapStage, pings: StoredPing[], viewport: MapViewport | null): {
  heat: Record<string, number> | undefined;
  marks: StageMark[];
} {
  const key = stage.level === 'nation' ? 'nation' : stage.level === 'sido' ? `sido:${stage.code}`
    : stage.level === 'sgg' && stage.code ? `sgg:${stage.code}` : null;
  const namesOnly = key?.startsWith('sgg:') ?? false;
  const [areas, setAreas] = useState<{ key: string; list: AdminArea[] } | null>(null);
  useEffect(() => {
    if (!key) return;
    let live = true;
    const load = key === 'nation' ? areaService().sidoList()
      : key.startsWith('sido:') ? areaService().sggList(key.slice(5)) : areaService().dongList(key.slice(4));
    void load.then((list) => {
      if (live) setAreas({ key, list });
    });
    return () => {
      live = false;
    };
  }, [key]);
  const list = key && areas?.key === key ? areas.list : null;
  const by = useMemo(() => (list ? pingsByArea(list, namesOnly ? [] : pings) : null), [list, pings, namesOnly]);
  const heat = useMemo(() => (by && !namesOnly ? heatByArea(by) : undefined), [by, namesOnly]);
  // The zoom (pixels per degree), rounded: a drag keeps it.
  const scale = viewport ? Math.round(Math.log2(viewport.widthPx / (viewport.bounds.east - viewport.bounds.west)) * 8) : null;
  const marks = useMemo(() => {
    if (!list || !by || !viewport) return [];
    return placeStageMarks(list, by, viewport, key === 'nation' ? shortSidoName : key?.startsWith('sido:') ? shortSggName : (name) => name);
    // Not on every viewport: only when the zoom changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, by, scale, key]);
  return { heat: key ? heat : undefined, marks: key ? marks : [] };
}
