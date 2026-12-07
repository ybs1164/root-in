import { useEffect, useRef, useState } from 'react';
import type { AreaShapes } from '../domain/adminAreas';
import type { LabelCover } from '../domain/areaLabels';
import type { MapViewport } from '../domain/districtMap';
import { AreaRenderer, type AreaUpdate } from '../services/areaRenderer';
import { mapDataRoot } from '../lib/mapData';
import type { AreaStage } from '../domain/mapStage';

interface AreaRequest {
  viewport: MapViewport;
  cover?: LabelCover;
  stage?: AreaStage;
}

interface AreaClient {
  request(request: AreaRequest): void;
  dispose(): void;
}

/**
 * Sends screens to the one area worker (fetching, caching and rounding all
 * happen there, so pans never stall the main thread). Every update the
 * worker sends is applied, even one for a screen since passed: the worker
 * compares the next screen against what it last sent, so skipping one here
 * would leave the two out of step. Falls back to the main thread where
 * there are no workers (tests) or the worker fails to start.
 */
function createAreaClient(apply: (update: AreaUpdate) => void): AreaClient {
  let latest = 0;
  let disposed = false;
  let last: AreaRequest | null = null;
  let local: AreaRenderer | null = null;
  const renderLocally = (id: number, { viewport, cover, stage }: AreaRequest) => {
    local ??= new AreaRenderer();
    const applyLive = (update: AreaUpdate | null) => {
      if (update && !disposed) apply(update);
    };
    void local.render(viewport, { cover, stage }, () => id === latest, applyLive).then(applyLive);
  };
  let worker: Worker | null = null;
  if (typeof Worker !== 'undefined') {
    try {
      worker = new Worker(new URL('../services/areaMap.worker.ts', import.meta.url), { type: 'module' });
      // Where the area files and base map tiles are, resolved against the page (see StaticAdminAreaService).
      const at = (folder: string) => new URL(`${mapDataRoot()}${folder}`, document.baseURI).href;
      worker.postMessage({ base: at('admin/'), mapBase: at('base/') });
      worker.onmessage = (event: MessageEvent<{ update?: AreaUpdate; error?: string }>) => {
        if (event.data.update && !disposed) apply(event.data.update);
        else if (event.data.error && import.meta.env.DEV) console.warn('Admin areas rendering failed', event.data.error);
      };
      worker.onerror = () => {
        worker?.terminate();
        worker = null;
        if (last && !disposed) renderLocally(++latest, last);
      };
    } catch {
      worker = null;
    }
  }
  return {
    request(request) {
      last = request;
      const id = ++latest;
      if (worker) worker.postMessage({ id, ...request });
      else renderLocally(id, request);
    },
    dispose() {
      disposed = true;
      worker?.terminate();
    },
  };
}

/**
 * Every 시군구 (or 시도, zoomed out) across the viewport split into its
 * sub-areas, with the areas' names. Redrawn
 * when the zoom or the focus changes or the screen leaves what was drawn;
 * the old shapes stay up meanwhile.
 */
export function useAreaMap(viewport: MapViewport | null, cover?: LabelCover, stage?: AreaStage): AreaShapes | null {
  const [shapes, setShapes] = useState<AreaShapes | null>(null);
  const client = useRef<AreaClient | null>(null);
  useEffect(() => {
    const created = createAreaClient((update) => {
      if ('shapes' in update) setShapes((current) => ({ ...update.shapes,
        base: 'base' in update.shapes ? update.shapes.base : current?.base }));
      // Same polygons, labels moved: the maps keep their drawn polygons.
      else setShapes((current) => (current ? { ...current, labels: update.labels } : current));
    });
    client.current = created;
    return () => {
      created.dispose();
      client.current = null;
    };
  }, []);
  const bounds = viewport?.bounds;
  const key = bounds
    ? [bounds.west, bounds.south, bounds.east, bounds.north, viewport?.widthPx, cover && Object.values(cover).join(), stage && JSON.stringify(stage)].join(',')
    : '';
  // A new step of the main map is one move, not a stream of pan frames: no need to wait for the next.
  const stageKey = stage ? `${stage.level}:${'code' in stage ? stage.code : ''}` : '';
  const sentStage = useRef(stageKey);
  useEffect(() => {
    if (!viewport) return;
    const stepped = stageKey !== sentStage.current;
    sentStage.current = stageKey;
    const timer = setTimeout(() => client.current?.request({ viewport, cover, stage }), stepped ? 0 : 100);
    return () => clearTimeout(timer);
    // The key covers the bounds, pixel width and cover the result depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return shapes;
}
