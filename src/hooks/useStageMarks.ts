import { useEffect, useMemo, useState } from 'react';
import type { AdminArea } from '../domain/adminAreas';
import type { StoredPing } from '../domain/dayPings';
import type { MapViewport } from '../domain/districtMap';
import { shortSggName, shortSidoName, type MapStage } from '../domain/mapStage';
import { heatByArea, pingsByArea, placeStageMarks, type StageMark } from '../domain/stageMarks';
import { areaService } from './useMapStage';

/**
 * A and B's pieces (every 시도, or the 시군구 of one) shaded by my pings in
 * them, with their names and newest pings laid on them. Placed once per
 * stage and zoom: a drag moves the map, not the marks on it.
 */
export function useStageMarks(stage: MapStage, pings: StoredPing[], viewport: MapViewport | null): {
  heat: Record<string, number> | undefined;
  marks: StageMark[];
} {
  const key = stage.level === 'nation' ? 'nation' : stage.level === 'sido' ? `sido:${stage.code}` : null;
  const [areas, setAreas] = useState<{ key: string; list: AdminArea[] } | null>(null);
  useEffect(() => {
    if (!key) return;
    let live = true;
    const load = key === 'nation' ? areaService().sidoList() : areaService().sggList(key.slice(5));
    void load.then((list) => {
      if (live) setAreas({ key, list });
    });
    return () => {
      live = false;
    };
  }, [key]);
  const list = key && areas?.key === key ? areas.list : null;
  const by = useMemo(() => (list ? pingsByArea(list, pings) : null), [list, pings]);
  const heat = useMemo(() => (by ? heatByArea(by) : undefined), [by]);
  // The zoom (pixels per degree), rounded: A and B don't zoom, so a drag keeps it.
  const scale = viewport ? Math.round(Math.log2(viewport.widthPx / (viewport.bounds.east - viewport.bounds.west)) * 8) : null;
  const marks = useMemo(() => {
    if (!list || !by || !viewport) return [];
    return placeStageMarks(list, by, viewport, key === 'nation' ? shortSidoName : shortSggName);
    // Not on every viewport: only when the zoom changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, by, scale, key]);
  return { heat: key ? heat : undefined, marks: key ? marks : [] };
}
