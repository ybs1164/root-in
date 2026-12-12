/**
 * The sticker group editor (dev only, tools/sticker-groups/index.html on the
 * dev server): sort the place stickers into 스티커 선택's groups by hand, name
 * each group and pick the sticker on its chip, then copy or save the file to
 * hand over. Nothing here changes the app; the file is put in with
 * scripts/apply-sticker-groups.ts.
 *
 * Click stickers to select them (shift-click selects a run), then 여기로 옮기기
 * on a group — or drag them onto it; dropped on a sticker they go in just
 * before it, which is also how a group's own order is changed (or ← → with
 * stickers selected). 대표로 makes the one selected sticker the
 * group's chip; double-clicking a sticker does the same.
 */

import React, { useEffect, useMemo, useState, type CSSProperties } from 'react';
import ReactDOM from 'react-dom/client';
import { poiStickerUrl } from '../domain/poiAppearance';
import type { PlaceKind } from '../domain/placeKinds';
import stickerGroupFile from '../domain/stickerGroups.json';
import { fitSticker, formatStickerGroups, readStickerGroups, STICKER_GROUP_LABEL_MAX, type StickerSection } from '../domain/stickerChoices';
import '../styles.css';
import './stickerGroupEditor.css';

/** The work in progress, kept in this browser between visits (a tool's own key, not the app's). */
const DRAFT_KEY = 'goodroot-tools:sticker-groups:v1';

interface Group {
  id: string;
  label: string;
  cover: PlaceKind | null;
  kinds: PlaceKind[];
}

let nextId = 0;
const newId = () => `g${Date.now().toString(36)}${(nextId++).toString(36)}`;
const fromSections = (sections: readonly StickerSection[]): Group[] => sections.map((s) => ({ id: newId(), label: s.label, cover: s.cover, kinds: [...s.kinds] }));
const appGroups = () => fromSections(readStickerGroups(stickerGroupFile));

function loadDraft(): Group[] {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    // Read back through the app's own check, so a draft never holds what the app would refuse.
    if (raw) return fromSections(readStickerGroups(JSON.parse(raw)));
  } catch {
    // A broken draft: start from the app's file.
  }
  return appGroups();
}

/** The groups as the app's file: unnamed groups get a name so nothing is silently lost. */
const toSections = (groups: readonly Group[]): StickerSection[] =>
  groups
    .filter((g) => g.kinds.length)
    .map((g, i) => ({ label: g.label.trim() || `분류 ${i + 1}`, cover: g.cover && g.kinds.includes(g.cover) ? g.cover : g.kinds[0], kinds: g.kinds }));

function Sticker({ kind }: { kind: PlaceKind }) {
  const url = poiStickerUrl(kind);
  const fit = fitSticker(kind);
  return (
    <span className="ping-stickers__art sge__art" aria-hidden>
      {url && <img src={url} alt="" draggable={false} style={{ '--fit-scale': fit.scale, '--fit-x': `${fit.x * 100}%`, '--fit-y': `${fit.y * 100}%` } as CSSProperties} />}
    </span>
  );
}

function Editor() {
  const [groups, setGroups] = useState<Group[]>(loadDraft);
  const [selected, setSelected] = useState<PlaceKind[]>([]);
  const [anchor, setAnchor] = useState<PlaceKind | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  // The sticker a drag would go in front of (null: the end of the group).
  const [dropBefore, setDropBefore] = useState<PlaceKind | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    localStorage.setItem(DRAFT_KEY, formatStickerGroups(toSections(groups)));
  }, [groups]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 2200);
    return () => clearTimeout(t);
  }, [notice]);

  const order = useMemo(() => groups.flatMap((g) => g.kinds), [groups]);
  const text = useMemo(() => formatStickerGroups(toSections(groups)), [groups]);
  const changed = text !== formatStickerGroups(readStickerGroups(stickerGroupFile));

  const patch = (id: string, change: Partial<Group>) => setGroups((now) => now.map((g) => (g.id === id ? { ...g, ...change } : g)));
  const select = (kind: PlaceKind, event: React.MouseEvent) => {
    if (event.shiftKey && anchor) {
      const [a, b] = [order.indexOf(anchor), order.indexOf(kind)].sort((x, y) => x - y);
      setSelected((now) => [...new Set([...now, ...order.slice(a, b + 1)])]);
      return;
    }
    setAnchor(kind);
    setSelected((now) => (now.includes(kind) ? now.filter((k) => k !== kind) : [...now, kind]));
  };
  /**
   * Moves stickers into a group, in the order they're shown in: in front of
   * `before` when given (a sticker of that group not being moved), else at its end.
   */
  const moveTo = (id: string, kinds: readonly PlaceKind[], before: PlaceKind | null = null) => {
    if (!kinds.length) return;
    const moving = order.filter((k) => kinds.includes(k));
    setGroups((now) =>
      now.map((g) => {
        const rest = g.kinds.filter((k) => !moving.includes(k));
        if (g.id !== id) return { ...g, kinds: rest, cover: g.cover && rest.includes(g.cover) ? g.cover : null };
        const at = before && rest.includes(before) ? rest.indexOf(before) : rest.length;
        return { ...g, kinds: [...rest.slice(0, at), ...moving, ...rest.slice(at)] };
      }),
    );
    setSelected([]);
  };
  /** The selected stickers of a group one place earlier or later, keeping them selected. */
  const nudge = (id: string, by: -1 | 1) =>
    setGroups((now) =>
      now.map((g) => {
        if (g.id !== id) return g;
        const kinds = [...g.kinds];
        const picked = (k: PlaceKind) => selected.includes(k);
        // Walk from the side they move towards, so a run of selected stickers moves as one.
        const idx = kinds.map((_, i) => i);
        for (const i of by < 0 ? idx : idx.reverse()) {
          const j = i + by;
          if (!picked(kinds[i]) || j < 0 || j >= kinds.length || picked(kinds[j])) continue;
          [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
        }
        return { ...g, kinds };
      }),
    );
  const setCover = (id: string, kind: PlaceKind) => {
    const group = groups.find((g) => g.id === id);
    if (group && !group.kinds.includes(kind)) moveTo(id, [kind]);
    patch(id, { cover: kind });
    setSelected([]);
  };
  const shift = (id: string, by: -1 | 1) =>
    setGroups((now) => {
      const i = now.findIndex((g) => g.id === id);
      const j = i + by;
      if (i < 0 || j < 0 || j >= now.length) return now;
      const next = [...now];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  /** A group taken away: its stickers go to the one above (else below), so none is lost. */
  const remove = (id: string) =>
    setGroups((now) => {
      const i = now.findIndex((g) => g.id === id);
      if (i < 0 || now.length < 2) return now;
      const heir = now[i > 0 ? i - 1 : 1];
      return now.filter((g) => g.id !== id).map((g) => (g.id === heir.id ? { ...g, kinds: [...g.kinds, ...now[i].kinds] } : g));
    });
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setNotice('복사했어요. 채팅에 붙여 넣어 주세요.');
  };
  const save = () => {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: 'sticker-groups.json' });
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="sge">
      <header className="sge__head">
        <h1>스티커 분류 편집기</h1>
        <p className="sge__hint">
          스티커를 눌러 고르고(shift로 범위) <b>여기로 옮기기</b>, 또는 분류 위로 끌어 놓기. 다른 스티커 위에 놓으면 그 앞에 들어가요(분류 안 순서 바꾸기도 같음, 고른 뒤 ← →도 됨). 스티커를 두 번 누르면 그 분류의 대표 아이콘. 다 하면 <b>복사</b>해서 채팅에 붙여 주세요.
        </p>
        <div className="sge__actions">
          <span className="sge__count">
            {groups.length}개 분류 · {order.length}개 스티커{selected.length ? ` · ${selected.length}개 고름` : ''}
          </span>
          {selected.length > 0 && <button onClick={() => setSelected([])}>선택 풀기</button>}
          <button onClick={() => setGroups((now) => [...now, { id: newId(), label: '새 분류', cover: null, kinds: [] }])}>+ 새 분류</button>
          <button
            disabled={!changed}
            onClick={() => {
              if (confirm('앱에 적용된 분류로 되돌릴까요? 지금 고친 것은 사라져요.')) {
                setGroups(appGroups());
                setSelected([]);
              }
            }}
          >
            앱 값으로 되돌리기
          </button>
          <button onClick={save}>파일로 저장</button>
          <button className="is-main" onClick={() => void copy()}>
            복사
          </button>
        </div>
        {notice && <p className="sge__notice">{notice}</p>}
      </header>
      <main className="sge__groups">
        {groups.map((g, i) => {
          const cover = g.cover && g.kinds.includes(g.cover) ? g.cover : (g.kinds[0] ?? null);
          const mineSelected = selected.filter((k) => g.kinds.includes(k));
          return (
            <section
              key={g.id}
              className={`sge__group ${dropOn === g.id ? 'is-drop' : ''}`}
              onDragOver={(event) => {
                event.preventDefault();
                setDropOn(g.id);
                if (!(event.target as HTMLElement).closest('.sge__cell')) setDropBefore(null);
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropOn(null);
              }}
              onDrop={(event) => {
                event.preventDefault();
                setDropOn(null);
                setDropBefore(null);
                const kind = event.dataTransfer.getData('text/plain') as PlaceKind;
                const moving = selected.includes(kind) ? selected : [kind];
                moveTo(g.id, moving, dropBefore && !moving.includes(dropBefore) ? dropBefore : null);
              }}
            >
              <div className="sge__group-head">
                <span className="sge__cover" title="대표 아이콘 (칩에 보이는 그림)">
                  {cover ? <Sticker kind={cover} /> : <span className="sge__cover-none">없음</span>}
                </span>
                <input
                  className="sge__name"
                  value={g.label}
                  maxLength={STICKER_GROUP_LABEL_MAX}
                  aria-label="분류 이름"
                  onChange={(event) => patch(g.id, { label: event.target.value })}
                />
                <span className="sge__n">{g.kinds.length}개</span>
                <button disabled={!selected.length} onClick={() => moveTo(g.id, selected)}>
                  여기로 옮기기{selected.length ? ` (${selected.length})` : ''}
                </button>
                <button disabled={selected.length !== 1} onClick={() => setCover(g.id, selected[0])} title="고른 스티커 하나를 이 분류의 대표 아이콘으로">
                  대표로
                </button>
                <button disabled={!mineSelected.length} onClick={() => nudge(g.id, -1)} title="고른 스티커를 한 칸 앞으로">
                  ← 앞으로
                </button>
                <button disabled={!mineSelected.length} onClick={() => nudge(g.id, 1)} title="고른 스티커를 한 칸 뒤로">
                  뒤로 →
                </button>
                <button disabled={i === 0} onClick={() => shift(g.id, -1)} aria-label="위로">
                  ↑
                </button>
                <button disabled={i === groups.length - 1} onClick={() => shift(g.id, 1)} aria-label="아래로">
                  ↓
                </button>
                <button
                  disabled={groups.length < 2}
                  onClick={() => {
                    if (!g.kinds.length || confirm(`'${g.label}' 분류를 지울까요? 안의 스티커 ${g.kinds.length}개는 바로 위 분류로 가요.`)) remove(g.id);
                  }}
                >
                  삭제
                </button>
                {mineSelected.length > 0 && <span className="sge__n">{mineSelected.length}개 고름</span>}
              </div>
              <div className="sge__cells">
                {g.kinds.map((k) => (
                  <button
                    key={k}
                    className={`sge__cell ${selected.includes(k) ? 'is-on' : ''} ${k === cover ? 'is-cover' : ''} ${dropBefore === k ? 'is-before' : ''}`}
                    draggable
                    title={k}
                    onDragStart={(event) => {
                      event.dataTransfer.setData('text/plain', k);
                      event.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragOver={() => setDropBefore(k)}
                    onDragEnd={() => {
                      setDropOn(null);
                      setDropBefore(null);
                    }}
                    onClick={(event) => select(k, event)}
                    onDoubleClick={() => setCover(g.id, k)}
                  >
                    <Sticker kind={k} />
                    <span className="sge__kind">{k}</span>
                    {k === cover && <span className="sge__star">대표</span>}
                  </button>
                ))}
                {!g.kinds.length && <p className="sge__empty">스티커를 여기로 옮겨 주세요. 비어 있는 분류는 앱에 안 들어가요.</p>}
              </div>
            </section>
          );
        })}
      </main>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Editor />
  </React.StrictMode>,
);
