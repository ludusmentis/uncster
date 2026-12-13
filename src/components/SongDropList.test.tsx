/**
 * Tests for SongDropList (M010 / S01, T01) — button-based placement.
 *
 * The hidden song's ? box repositions itself within the list via real
 * ▲/▼/✓ buttons: the candidate index starts at 0 (top), ▲/▼ move one
 * row at a time (aria-disabled at the bounds, never `disabled`), and ✓
 * submits onPlace(candidateIndex). Rendering is verified with
 * react-test-renderer (node-pure, no jsdom, per project convention):
 * spliced render order, button semantics, and the MEM092
 * zero-song-metadata contract on the hidden slot.
 */

import { describe, expect, it, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import SongDropList from './SongDropList';
import type { TurnSong } from '../game/turnEngine';

const songs: TurnSong[] = [
  { name: 'Start Card Song', releaseYear: '2001' },
  { name: 'Older Song', releaseYear: '1994' },
  { name: 'Newer Song', releaseYear: '2010' },
];

function findHiddenSlot(root: TestRenderer.ReactTestRenderer) {
  const handle = root.root.findAll((n) =>
    typeof n.props === 'object' && n.props !== null && 'data-hidden-id' in (n.props as Record<string, unknown>),
  );
  expect(handle).toHaveLength(1);
  return handle[0];
}

/** Find a game-list row by its title text. */
function findRow(root: TestRenderer.ReactTestRenderer, title: string) {
  const row = root.root.findAll((n) => (n.props.className ?? '').includes('game-list-row'))
    .find((n) => n.findByProps({ className: 'track-title' }).children.includes(title));
  expect(row).toBeDefined();
  return row!;
}

function glyphButton(slot: TestRenderer.ReactTestInstance, glyph: '▲' | '▼' | '✓') {
  const btn = slot.findAll((n) => n.type === 'button').find((n) => {
    const text = (n.children as unknown[]).map((c) => {
      const inst = c as TestRenderer.ReactTestInstance;
      return typeof inst === 'string' ? inst : inst.children?.join('') ?? '';
    }).join('');
    return text === glyph;
  });
  expect(btn).toBeDefined();
  return btn!;
}

function clickGlyph(slot: TestRenderer.ReactTestInstance, glyph: '▲' | '▼' | '✓'): void {
  act(() => {
    (glyphButton(slot, glyph).props as { onClick: (e: unknown) => void }).onClick({});
  });
}

/** Splice order of the list: 'hidden' marker or a song name, in DOM order. */
function listOrder(root: TestRenderer.ReactTestRenderer): string[] {
  const list = root.root.findAll((n) =>
    String((n.props as { className?: string }).className ?? '').includes('song-drop-list'))[0];
  expect(list).toBeDefined();
  return list.children.map((child) => {
    const inst = child as TestRenderer.ReactTestInstance;
    if ('data-hidden-id' in (inst.props as Record<string, unknown>)) return 'hidden';
    return (inst.findByProps({ className: 'track-title' }).children as string[]).join('');
  });
}

describe('SongDropList game rows (M008 / S02-T2, unchanged layout)', () => {
  it('rows are year-first with no ordinal index', () => {
    const root = TestRenderer.create(
      <SongDropList songs={songs} hiddenId={null} onPlace={vi.fn()} />,
    );
    const rows = root.root.findAll((n) => (n.props.className ?? '').includes('game-list-row'));
    expect(rows).toHaveLength(3);
    expect(root.root.findAll((n) => (n.props.className ?? '') === 'track-index')).toHaveLength(0);
    for (const row of rows) {
      const first = row.children[0] as TestRenderer.ReactTestInstance;
      expect(first.props.className).toBe('game-year-large');
    }
  });

  it('year span renders the song release year, or — when unknown', () => {
    const root = TestRenderer.create(
      <SongDropList songs={songs} hiddenId={null} onPlace={vi.fn()} />,
    );
    const row0 = findRow(root, 'Start Card Song');
    const year = row0.children[0] as TestRenderer.ReactTestInstance;
    expect(year.children).toEqual(['2001']);
    const row2 = findRow(root, 'Newer Song');
    expect((row2.children[0] as TestRenderer.ReactTestInstance).children).toEqual(['2010']);
  });

  it('renders artist in .track-artist, falling back to — when absent', () => {
    const withArtist: TurnSong[] = [
      { name: 'Titled', releaseYear: '1999', artist: 'Alpha, Beta' },
      { name: 'No Artist', releaseYear: '1988' },
    ];
    const root = TestRenderer.create(
      <SongDropList songs={withArtist} hiddenId={null} onPlace={vi.fn()} />,
    );
    const r0 = findRow(root, 'Titled');
    expect((r0.findByProps({ className: 'track-artist' }) as TestRenderer.ReactTestInstance).children).toEqual(['Alpha, Beta']);
    const r1 = findRow(root, 'No Artist');
    expect((r1.findByProps({ className: 'track-artist' }) as TestRenderer.ReactTestInstance).children).toEqual(['—']);
  });

  it('cover img when coverUrl set; 🎵 placeholder when absent', () => {
    const withCover: TurnSong[] = [
      { name: 'With Cover', releaseYear: '2005', coverUrl: 'https://i/cover.jpg' },
      { name: 'No Cover', releaseYear: '1992' },
    ];
    const root = TestRenderer.create(
      <SongDropList songs={withCover} hiddenId={null} onPlace={vi.fn()} />,
    );
    const r0 = findRow(root, 'With Cover');
    const img = r0.findByProps({ className: 'track-cover' }) as TestRenderer.ReactTestInstance;
    expect(img.props.src).toBe('https://i/cover.jpg');
    expect(img.props.alt).toBe('');
    const r1 = findRow(root, 'No Cover');
    const ph = r1.findByProps({ className: 'track-cover-placeholder' }) as TestRenderer.ReactTestInstance;
    expect(ph.children).toEqual(['🎵']);
    expect(r1.findAll((n) => (n.props.className ?? '') === 'track-cover')).toHaveLength(0);
  });
});

describe('SongDropList button-based placement (M010 / S01-T01)', () => {
  it('candidate starts at the top: the hidden slot renders before row 0', () => {
    const root = TestRenderer.create(
      <SongDropList songs={songs} hiddenId="turn:0:0:1" onPlace={vi.fn()} />,
    );
    expect(listOrder(root)).toEqual(['hidden', 'Start Card Song', 'Older Song', 'Newer Song']);
  });

  it('renders no hidden slot when hiddenId is null (no placement awaited)', () => {
    const root = TestRenderer.create(
      <SongDropList songs={songs} hiddenId={null} onPlace={vi.fn()} />,
    );
    expect(
      root.root.findAll((n) => 'data-hidden-id' in (n.props as Record<string, unknown>)),
    ).toHaveLength(0);
    expect(listOrder(root)).toEqual(['Start Card Song', 'Older Song', 'Newer Song']);
  });

  it('▼ relocates the box down one row at a time', () => {
    const root = TestRenderer.create(
      <SongDropList songs={songs} hiddenId="h" onPlace={vi.fn()} />,
    );
    clickGlyph(findHiddenSlot(root), '▼');
    expect(listOrder(root)).toEqual(['Start Card Song', 'hidden', 'Older Song', 'Newer Song']);
    clickGlyph(findHiddenSlot(root), '▼');
    expect(listOrder(root)).toEqual(['Start Card Song', 'Older Song', 'hidden', 'Newer Song']);
  });

  it('▲ relocates the box back up', () => {
    const root = TestRenderer.create(
      <SongDropList songs={songs} hiddenId="h" onPlace={vi.fn()} />,
    );
    clickGlyph(findHiddenSlot(root), '▼');
    clickGlyph(findHiddenSlot(root), '▼');
    clickGlyph(findHiddenSlot(root), '▲');
    expect(listOrder(root)).toEqual(['Start Card Song', 'hidden', 'Older Song', 'Newer Song']);
  });

  it('the hidden slot can reach the bottom (after the final row)', () => {
    const root = TestRenderer.create(
      <SongDropList songs={songs} hiddenId="h" onPlace={vi.fn()} />,
    );
    const slot = findHiddenSlot(root);
    clickGlyph(slot, '▼');
    clickGlyph(slot, '▼');
    clickGlyph(slot, '▼');
    expect(listOrder(root)).toEqual(['Start Card Song', 'Older Song', 'Newer Song', 'hidden']);
  });

  it('▲ is aria-disabled (but enabled) at the top; ▼ aria-disabled (but enabled) at the bottom', () => {
    const root = TestRenderer.create(
      <SongDropList songs={songs} hiddenId="h" onPlace={vi.fn()} />,
    );
    const up = glyphButton(findHiddenSlot(root), '▲');
    const down = glyphButton(findHiddenSlot(root), '▼');
    expect(up.props['aria-disabled']).toBe(true);
    expect(up.props.disabled).toBeUndefined(); // NOT disabled — stays focusable
    expect(down.props['aria-disabled']).toBe(false);

    const slot = findHiddenSlot(root);
    clickGlyph(slot, '▼');
    clickGlyph(slot, '▼');
    clickGlyph(slot, '▼'); // now at the bottom
    const bottom = findHiddenSlot(root);
    expect(glyphButton(bottom, '▲').props['aria-disabled']).toBe(false);
    expect(glyphButton(bottom, '▼').props['aria-disabled']).toBe(true);
    expect(glyphButton(bottom, '▼').props.disabled).toBeUndefined();
  });

  it('▲ at the top does not move the box; ▼ at the bottom does not move it', () => {
    const root = TestRenderer.create(
      <SongDropList songs={songs} hiddenId="h" onPlace={vi.fn()} />,
    );
    clickGlyph(findHiddenSlot(root), '▲');
    expect(listOrder(root)[0]).toBe('hidden');
    const slot = findHiddenSlot(root);
    clickGlyph(slot, '▼');
    clickGlyph(slot, '▼');
    clickGlyph(slot, '▼');
    clickGlyph(slot, '▼'); // already at bottom
    expect(listOrder(root)[3]).toBe('hidden');
  });

  it('✓ fires onPlace with the current candidate index', () => {
    const onPlace = vi.fn();
    const root = TestRenderer.create(
      <SongDropList songs={songs} hiddenId="h" onPlace={onPlace} />,
    );
    clickGlyph(findHiddenSlot(root), '✓');
    expect(onPlace).toHaveBeenCalledWith(0);

    clickGlyph(findHiddenSlot(root), '▼');
    clickGlyph(findHiddenSlot(root), '▼');
    clickGlyph(findHiddenSlot(root), '✓');
    expect(onPlace).toHaveBeenLastCalledWith(2);
    expect(onPlace).toHaveBeenCalledTimes(2);
  });

  it('buttons carry accessible labels', () => {
    const root = TestRenderer.create(
      <SongDropList songs={songs} hiddenId="h" onPlace={vi.fn()} />,
    );
    const slot = findHiddenSlot(root);
    expect(glyphButton(slot, '▲').props['aria-label']).toBe('Move hidden song up one position');
    expect(glyphButton(slot, '▼').props['aria-label']).toBe('Move hidden song down one position');
    expect(glyphButton(slot, '✓').props['aria-label']).toContain('Place hidden song');
  });

  it('resets to the top when hiddenId changes (StrictMode-safe derivation, MEM042)', () => {
    const onPlace = vi.fn();
    let root!: TestRenderer.ReactTestRenderer;
    act(() => {
      root = TestRenderer.create(
        <SongDropList songs={songs} hiddenId="h1" onPlace={onPlace} />,
      );
    });
    clickGlyph(findHiddenSlot(root), '▼');
    clickGlyph(findHiddenSlot(root), '▼');
    expect(listOrder(root)[2]).toBe('hidden');

    // A new hidden song (next turn) always starts at the top — the reset
    // is derived from hiddenId during render, not a lazy initializer.
    act(() => {
      root.update(<SongDropList songs={songs} hiddenId="h2" onPlace={onPlace} />);
    });
    expect(listOrder(root)[0]).toBe('hidden');
    clickGlyph(findHiddenSlot(root), '✓');
    expect(onPlace).toHaveBeenCalledWith(0);
  });

  it('submit button carries the spacing class (M011 / S02-T1)', () => {
    const root = TestRenderer.create(
      <SongDropList songs={songs} hiddenId="h" onPlace={vi.fn()} />,
    );
    expect(glyphButton(findHiddenSlot(root), '✓').props.className).toContain(
      'game-place-btn--submit',
    );
  });

  it('hidden slot keeps zero song metadata: ? glyph + opaque handle only (MEM092)', () => {
    const withCover: TurnSong[] = [
      { name: 'With Cover', releaseYear: '2005', artist: 'Alpha', coverUrl: 'https://i/cover.jpg' },
    ];
    const root = TestRenderer.create(
      <SongDropList songs={withCover} hiddenId="turn:0:0:1" onPlace={vi.fn()} />,
    );
    const slot = findHiddenSlot(root);
    // Zero metadata on the slot element itself: no title/artist/year props.
    const propKeys = Object.keys(slot.props).filter((k) => !k.startsWith('__'));
    expect(propKeys.join(',')).not.toMatch(/title|artist|year|cover/i);
    expect(slot.props['data-hidden-id']).toBe('turn:0:0:1');
    // The glyph is present; no song name/year/artist/cover anywhere in the slot.
    expect(slot.findByProps({ className: 'game-hidden-glyph' }).children).toEqual(['?']);
    // Every string rendered inside the slot (glyph, button labels, aria
    // labels) — none may carry song metadata.
    const slotStrings: string[] = [];
    const collect = (n: TestRenderer.ReactTestInstance) => {
      slotStrings.push(String(n.props['aria-label'] ?? ''));
      for (const c of n.children) {
        if (typeof c === 'string') slotStrings.push(c);
        else collect(c as TestRenderer.ReactTestInstance);
      }
    };
    collect(slot);
    const slotText = slotStrings.join(' ');
    expect(slotText).not.toContain('With Cover');
    expect(slotText).not.toContain('2005');
    expect(slotText).not.toContain('Alpha');
    expect(slotText).not.toContain('i/cover.jpg');
    // The slot subtree contains no img (no cover art leak).
    expect(slot.findAll((n) => n.type === 'img')).toHaveLength(0);
    // No drag-era attributes survive.
    expect(slot.props['aria-grabbed']).toBeUndefined();
    expect(slot.props.role).toBeUndefined();
    // No insertion gaps / drag handles remain.
    expect(root.root.findAll((n) => n.props['data-drop-index'] !== undefined)).toHaveLength(0);
    expect(root.root.findAll((n) =>
      String((n.props as { className?: string }).className ?? '').includes('game-drag-handle'),
    )).toHaveLength(0);
  });
});
