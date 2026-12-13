/**
 * Tests for the GameSetup view (M004 / S03, T5):
 * - the back-row button renders with its playlist path intent;
 * - the neon heading renders;
 * - no fetch happens at render time (renderToString runs no effects — the
 *   mount fetch happens in useEffect — but we keep the throwing-fetch spy
 *   so any render-time fetch leak fails loudly).
 *
 * Hydration/persistence and start-click behavior are covered by the T1/T2
 * unit tests and the T6 browser UAT; renderToString cannot run effects, so
 * this file does not attempt event simulation.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import TestRenderer, { act } from 'react-test-renderer';
import GameSetup from './GameSetup';

/*
 * M011 / S01 T2: the short-playlist warning must count unique song
 * identities (songKey), not raw tracks.total rows. These tests drive the
 * mounted component through react-test-renderer so the useEffect fetches
 * actually run (renderToString cannot run effects).
 */

const TOKENS_KEY = 'harlequin.spotify.tokens.v2';

function seedTokens(): void {
  localStorage.setItem(
    TOKENS_KEY,
    JSON.stringify({
      accessToken: 'test-at',
      refreshToken: 'test-rt',
      expiresAt: Date.now() + 3600000,
      scope: 'test',
    }),
  );
}

/** One player, songsToWin 4 — a 2-unique-track playlist trips the warning. */
function seedShortSetup(id: string): void {
  localStorage.setItem(
    `harlequin.setup.${id}`,
    JSON.stringify({ players: [{ id: 'p-1', name: 'Orlo' }], songsToWin: 4 }),
  );
}

function jsonResponse(payload: unknown, ok = true): Response {
  return {
    ok,
    status: ok ? 200 : 500,
    json: () => Promise.resolve(payload),
  } as unknown as Response;
}

function track(name: string, uri: string, linkedFrom?: string) {
  return {
    item: {
      id: uri,
      name,
      uri,
      type: 'track',
      artists: [{ id: 'a1', name: 'Artist' }],
      album: { images: [], release_date: '2000-01-01' },
      ...(linkedFrom ? { linked_from: { uri: linkedFrom } } : {}),
    },
  };
}

/**
 * Playlist metadata + items fixtures. 3 raw rows but only 2 unique song
 * identities: A twice and B once — the warning needs 2, the raw total 3.
 * (1 player × 4 songs to win = 4, so both counts trip the warning.)
 */
const DUP_ID = 'pl-dup';
const METADATA = { id: DUP_ID, name: 'Dup Playlist', tracks: { total: 3 } };
const ITEMS = {
  items: [
    track('A', 'spotify:track:A'),
    track('A', 'spotify:track:A'),
    track('B', 'spotify:track:B'),
  ],
  next: null,
  total: 3,
  limit: 100,
  offset: 0,
};

/**
 * Minimal structural type for react-test-renderer tree nodes —
 * @types/react-test-renderer@19 no longer exports ReactTestNode.
 */
type ReactTestNode = {
  children?: Array<string | ReactTestNode> | null;
};

/** Flatten a react-test-renderer tree into its concatenated text content. */
function textOf(node: unknown): string {
  if (!node) return '';
  if (Array.isArray(node)) return node.map(textOf).join('');
  const { children } = node as ReactTestNode;
  if (!children) return '';
  return children
    .map((c) => (typeof c === 'string' ? c : textOf(c)))
    .join('');
}

function stubFetch(
  metadata: Response,
  items: Response | Promise<Response>,
): void {
  vi.stubGlobal('fetch', vi.fn((url: string | URL | Request) => {
    const u = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
    if (u.includes('/items')) return Promise.resolve(items);
    return Promise.resolve(metadata);
  }));
}

async function renderSetup(id: string): Promise<string> {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<GameSetup id={id} />);
  });
  // Extra flushes so both mount effects (metadata + unique-count fetch)
  // and their state updates settle before assertions.
  await act(async () => {});
  await act(async () => {});
  return textOf(renderer.toJSON());
}

/** Minimal in-memory localStorage shim (mirrors src/routing.test.ts). */
class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  clear(): void {
    this.map.clear();
  }
}

describe('GameSetup (S03-T5)', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', new MemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders the back-row button and the heading', () => {
    const html = renderToString(<GameSetup id="pl-1" />);
    expect(html).toContain('Back to playlist');
    expect(html).toContain('neon-heading');
    expect(html).toContain('Game setup');
  });

  it('renders the loading state (fetch lives in useEffect, not render)', () => {
    vi.stubGlobal('fetch', vi.fn(() => {
      throw new Error('GameSetup must not fetch during render');
    }));
    const html = renderToString(<GameSetup id="pl-1" />);
    expect(html).toContain('Loading playlist');
  });

  it('renders the setup form surface: players, win condition, start', () => {
    vi.stubGlobal('fetch', vi.fn(() => {
      throw new Error('GameSetup must not fetch during render');
    }));
    const html = renderToString(<GameSetup id="pl-1" />);
    expect(html).toContain('Players');
    expect(html).toContain('Win condition');
    expect(html).toContain('songs-to-win');
    expect(html).toContain('player-name');
    expect(html).toContain('Start Game');
  });

  it('renders for URI-decoded ids without leaking them into fetches', () => {
    vi.stubGlobal('fetch', vi.fn(() => {
      throw new Error('GameSetup must not fetch during render');
    }));
    const html = renderToString(<GameSetup id="a b" />);
    expect(html).toContain('Game setup');
  });

  it('hydrates persisted players from localStorage per playlist', () => {
    localStorage.setItem(
      'harlequin.setup.pl-1',
      JSON.stringify({
        players: [{ id: 'p-1', name: 'Orlo' }],
        songsToWin: 10,
      }),
    );
    const html = renderToString(<GameSetup id="pl-1" />);
    expect(html).toContain('Orlo');
    // A different playlist hydrates its own (empty) state.
    const html2 = renderToString(<GameSetup id="pl-2" />);
    expect(html2).not.toContain('Orlo');
  });

  describe('hard mode', () => {
    it('renders the hard-mode checkbox in the add-player row', () => {
      vi.stubGlobal('fetch', vi.fn(() => {
        throw new Error('GameSetup must not fetch during render');
      }));
      const html = renderToString(<GameSetup id="pl-1" />);
      expect(html).toContain('player-hard-mode');
      expect(html).toContain('Hard mode');
    });

    it('marks hard-mode players with a skull icon in the player list', () => {
      vi.stubGlobal('fetch', vi.fn(() => {
        throw new Error('GameSetup must not fetch during render');
      }));
      localStorage.setItem(
        'harlequin.setup.pl-1',
        JSON.stringify({
          players: [
            { id: 'p-1', name: 'Orlo', hardMode: true },
            { id: 'p-2', name: 'Nina', hardMode: false },
          ],
          songsToWin: 10,
        }),
      );
      const html = renderToString(<GameSetup id="pl-1" />);
      expect(html).toContain('💀');
      expect(html).toContain('Orlo');
      // The skull marker is per hard-mode player, not global copy.
      expect(html).not.toContain('💀 Nina');
    });

    it('accounts for hard-mode quota in the short-playlist warning', async () => {
      seedTokens();
      // 1 hard-mode player, songsToWin 2 -> needs 4; playlist has 3 tracks.
      localStorage.setItem(
        `harlequin.setup.${DUP_ID}`,
        JSON.stringify({
          players: [{ id: 'p-1', name: 'Orlo', hardMode: true }],
          songsToWin: 2,
        }),
      );
      stubFetch(jsonResponse(METADATA), jsonResponse(ITEMS));
      const text = await renderSetup(DUP_ID);
      expect(text).toContain('4 songs could be needed');
    });
  });

  describe('unique-track counting (M011 / S01 T2)', () => {
    beforeEach(() => {
      seedTokens();
      seedShortSetup(DUP_ID);
    });

    it('warns with the deduplicated count, not raw tracks.total', async () => {
      stubFetch(jsonResponse(METADATA), jsonResponse(ITEMS));
      const text = await renderSetup(DUP_ID);
      // 3 raw rows collapse to 2 unique identities (A counted once).
      expect(text).toContain('2 unique tracks');
      expect(text).not.toContain('3 unique tracks');
    });

    it('falls back to raw tracks.total when the track fetch fails', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      stubFetch(jsonResponse(METADATA), jsonResponse({ error: 'boom' }, false));
      const text = await renderSetup(DUP_ID);
      // Log-and-continue: the raw total (3) backs the warning copy.
      expect(text).toContain('3 unique tracks');
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('failed to count unique tracks'),
        expect.anything(),
      );
      warn.mockRestore();
    });

    it('falls back to tracks.total while the track fetch is in flight', async () => {
      let resolveItems: (r: Response) => void = () => {};
      const itemsPromise = new Promise<Response>((res) => {
        resolveItems = res;
      });
      stubFetch(jsonResponse(METADATA), itemsPromise);
      let renderer!: TestRenderer.ReactTestRenderer;
      await act(async () => {
        renderer = TestRenderer.create(<GameSetup id={DUP_ID} />);
      });
      await act(async () => {});
      // Metadata is in but the count is not yet known: raw total (3).
      expect(textOf(renderer.toJSON())).toContain('3 unique tracks');
      await act(async () => {
        resolveItems(jsonResponse(ITEMS));
      });
      await act(async () => {});
      // Once counted, the warning switches to the deduplicated number.
      const text = textOf(renderer.toJSON());
      expect(text).toContain('2 unique tracks');
      expect(text).not.toContain('3 unique tracks');
    });
  });
});
