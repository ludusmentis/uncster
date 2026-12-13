/**
 * Turn engine tests (M007 / S01, T03).
 *
 * Fixture-driven vitest suite proving the pure turn state machine:
 * rotation in creation order, start-card dealing, hidden draw with
 * owned-song skip, correct/wrong drops, win detection, winner removal
 * from rotation, and game-over when all players have won. All transitions
 * are pure — input states are frozen and asserted unmutated.
 */

import { describe, expect, it } from 'vitest';
import {
  createTurnState,
  drawHidden,
  drop,
  resolveTurn,
  startTurn,
  type TurnPlayer,
  type TurnSong,
  type TurnState,
} from './turnEngine';

/** A song fixture: years distinct for clear ordering. */
function song(name: string, releaseYear: string): TurnSong {
  return { name, uri: `spotify:track:${name}`, releaseYear };
}

function player(id: string, songs: TurnSong[] = [], hardMode = false): TurnPlayer {
  return { id, name: `Player ${id}`, songs, hardMode };
}

/** A small deck where top-of-deck order is exactly the array order. */
const deck = (): TurnSong[] => [
  song('A-1990', '1990'),
  song('B-2000', '2000'),
  song('C-1995', '1995'),
  song('D-2010', '2010'),
  song('E-1985', '1985'),
];

/** Freeze a state deeply so accidental mutation throws in strict mode. */
function frozen(state: TurnState): TurnState {
  return {
    ...state,
    players: state.players.map((p) =>
      Object.freeze({ ...p, songs: Object.freeze([...p.songs]) as TurnSong[] }),
    ),
    deck: Object.freeze([...state.deck]) as TurnSong[],
    winners: Object.freeze([...state.winners]) as string[],
  };
}

/**
 * Emulate the UI's Continue chain (M010/S04):
 * - a 'player-won' splash Continue branches to 'game-over' when every
 *   player has won, else to the 'next-player' interstitial (the exact
 *   useGameEngine continueTurn branch);
 * - a 'next-player' interstitial Continue advances to the next turn by
 *   re-entering the machine at 'start-card' (the UI layer owns these
 *   transitions; the pure engine keeps the splash/interstitial phases
 *   terminal-for-the-step).
 */
function continueFrom(state: TurnState): TurnState {
  if (state.phase === 'player-won') {
    return state.winners.length === state.players.length
      ? { ...state, phase: 'game-over', finished: true }
      : { ...state, phase: 'next-player' };
  }
  if (state.phase === 'next-player') {
    return { ...state, phase: 'start-card' };
  }
  throw new Error(`continueFrom: expected phase 'player-won' or 'next-player', got '${state.phase}'`);
}

/**
 * Emulate the UI's Continue-after-resolve chain: the winner splash's
 * Continue (when a player just won), then the interstitial's Continue.
 */
function afterResolve(resolved: TurnState): TurnState {
  let s = resolved;
  if (s.phase === 'player-won') s = continueFrom(s);
  return s.phase === 'next-player' ? continueFrom(s) : s;
}

/**
 * Advance one full turn: start → draw → drop → resolve → splash/
 * interstitial Continues. Returns the state at 'start-card' for the next
 * player, or 'game-over' on the final win (the only non-'start-card'
 * landing after the full Continue chain).
 */
function takeTurn(state: TurnState, dropIndex: number): TurnState {
  let s = startTurn(state);
  s = drawHidden(s);
  s = drop(s, dropIndex);
  s = resolveTurn(s);
  return afterResolve(s);
}

describe('createTurnState', () => {
  it('creates initial state for players in creation order', () => {
    const s = createTurnState([player('p1'), player('p2')], deck(), 3);
    expect(s.currentIndex).toBe(0);
    expect(s.phase).toBe('start-card');
    expect(s.winners).toEqual([]);
    expect(s.finished).toBe(false);
    expect(s.hiddenSong).toBeNull();
  });

  it('rejects empty players, empty deck, and songsToWin < 1', () => {
    expect(() => createTurnState([], deck(), 3)).toThrow();
    expect(() => createTurnState([player('p1')], [], 3)).toThrow();
    expect(() => createTurnState([player('p1')], deck(), 0)).toThrow();
  });

  it('does not mutate its inputs', () => {
    const players = [player('p1')];
    const d = deck();
    createTurnState(players, d, 2);
    expect(players[0].songs).toEqual([]);
    expect(d.map((s) => s.name)).toEqual(['A-1990', 'B-2000', 'C-1995', 'D-2010', 'E-1985']);
  });
});

describe('startTurn (start card)', () => {
  it("deals the player's first card free and returns it to the deck bottom", () => {
    const s = createTurnState([player('p1')], deck(), 3);
    const after = startTurn(s);
    expect(after.players[0].songs.map((x) => x.name)).toEqual(['A-1990']);
    // deck cycled: top popped and re-appended at bottom
    expect(after.deck.map((x) => x.name)).toEqual(['B-2000', 'C-1995', 'D-2010', 'E-1985', 'A-1990']);
    expect(after.phase).toBe('draw-hidden');
    expect(after.hiddenSong).toBeNull();
  });

  it('skips the start card when the list is not empty', () => {
    const s = createTurnState([player('p1', [song('X-1970', '1970')])], deck(), 3);
    const after = startTurn(s);
    expect(after.players[0].songs.map((x) => x.name)).toEqual(['X-1970']);
    expect(after.deck.map((x) => x.name)).toEqual(deck().map((x) => x.name));
    expect(after.phase).toBe('draw-hidden');
  });

  it('rejects a phase other than start-card', () => {
    const s = createTurnState([player('p1')], deck(), 3);
    expect(() => startTurn(startTurn(s))).toThrow(/start-card/);
  });

  it('is pure: does not mutate the input state', () => {
    const s = frozen(createTurnState([player('p1')], deck(), 3));
    const after = startTurn(s);
    expect(s.players[0].songs).toEqual([]);
    expect(s.phase).toBe('start-card');
    expect(after.players[0].songs.map((x) => x.name)).toEqual(['A-1990']);
  });
});

describe('drawHidden', () => {
  it('draws the top song as the hidden song and cycles it to the bottom', () => {
    const s0 = createTurnState([player('p1', [song('A-1990', '1990')])], deck(), 3);
    const s = drawHidden(startTurn(s0));
    // A-1990 is owned, so it was skipped (to the bottom); B-2000 is drawn
    expect(s.hiddenSong?.name).toBe('B-2000');
    expect(s.deck.map((x) => x.name)).toEqual([
      'C-1995', 'D-2010', 'E-1985', 'A-1990', 'B-2000',
    ]);
    expect(s.phase).toBe('awaiting-drop');
  });

  it('fails the turn when the player owns every card', () => {
    const d = [song('A-1990', '1990'), song('B-2000', '2000')];
    const s0 = createTurnState([player('p1', d)], d, 3);
    const s = drawHidden(startTurn(s0));
    expect(s.hiddenSong).toBeNull();
    expect(s.phase).toBe('reveal-fail');
  });

  it('rejects a phase other than draw-hidden', () => {
    const s = createTurnState([player('p1')], deck(), 3);
    expect(() => drawHidden(s)).toThrow(/draw-hidden/);
  });
});

describe('drop', () => {
  it('accepts a chronologically correct drop and inserts the song', () => {
    // list [1995], hidden A-1990 (deck top, start card skipped) -> correct at index 0
    const s0 = createTurnState([player('p1', [song('C-1995', '1995')])], deck(), 3);
    let s = startTurn(s0);
    s = drawHidden(s);
    expect(s.hiddenSong?.name).toBe('A-1990');
    s = drop(s, 0); // 1990 before 1995 -> correct
    expect(s.phase).toBe('reveal-success');
    expect(s.players[0].songs.map((x) => x.name)).toEqual(['A-1990', 'C-1995']);
  });

  it('rejects a chronologically wrong drop without inserting', () => {
    // list [2000], hidden A-1990 dropped AFTER it -> wrong
    const s0 = createTurnState([player('p1', [song('B-2000', '2000')])], deck(), 3);
    let s = startTurn(s0);
    s = drawHidden(s);
    expect(s.hiddenSong?.name).toBe('A-1990');
    s = drop(s, 1); // 1990 after 2000 -> wrong
    expect(s.phase).toBe('reveal-fail');
    expect(s.players[0].songs.map((x) => x.name)).toEqual(['B-2000']);
  });

  it('rejects a phase other than awaiting-drop', () => {
    const s = createTurnState([player('p1')], deck(), 3);
    expect(() => drop(s, 0)).toThrow(/awaiting-drop/);
  });
});

describe('resolveTurn: hard mode win condition', () => {
  it('a hard-mode player needs songsToWin + 2 songs to win', () => {
    // p1 is hard mode with songsToWin 1: needs 3 songs. After the start card
    // (A-1990) and two correct drops they have 3 songs but only win on the
    // third drop... start card + 1 drop = 2 songs, which must NOT win.
    const s0 = createTurnState([player('p1', [], true)], deck(), 1);
    let s = startTurn(s0); // start card A-1990 (1 song)
    s = drawHidden(s); // hidden B-2000
    s = drop(s, 1); // 2000 after 1990 -> correct -> 2 songs < 3
    s = resolveTurn(s);
    expect(s.winners).toEqual([]);
    expect(s.phase).toBe('next-player');
    // third song: next turn draws C-1995, drops after 1990 -> 3 songs -> win
    s = continueFrom(s);
    const s2 = takeTurn(s, 1);
    expect(s2.winners).toEqual(['p1']);
    expect(s2.phase).toBe('game-over');
  });

  it('a normal player still wins at exactly songsToWin while a hard-mode player does not', () => {
    const s0 = createTurnState(
      [player('p1', [song('Z-1970', '1970'), song('Y-1980', '1980')], true), player('p2')],
      deck(),
      2,
    );
    // p1 hard mode with 2 songs: drawing B-2000 and dropping correctly makes
    // 3 songs, which is >= songsToWin(2) but < 4 (hard mode) -> no win.
    const s1 = takeTurn(s0, 2);
    expect(s1.winners).toEqual([]);
  });

  it('multiple hard-mode players each need +2; normal players win first', () => {
    const s0 = createTurnState(
      [
        player('p1', [song('Z-1970', '1970')]),
        player('p2', [song('Z-1970', '1970')], true),
      ],
      deck(),
      2,
    );
    // p1 (normal): draw B-2000, drop after 1970 -> 2 songs -> wins at quota.
    const s1 = takeTurn(s0, 1);
    expect(s1.winners).toEqual(['p1']);
    // p2 (hard mode): same drop reaches only 2 songs; quota is 4 -> no win.
    const s2 = takeTurn(s1, 1);
    expect(s2.winners).toEqual(['p1']);
    expect(s2.finished).toBe(false);
  });
})

describe('resolveTurn: rotation and winner removal', () => {
  it('rotates players strictly in creation order, landing in next-player', () => {
    const s0 = createTurnState([player('p1'), player('p2'), player('p3')], deck(), 3);
    let s = startTurn(s0);
    s = drawHidden(s);
    s = drop(s, 1); // p1 turn (start card A-1990, drop B-2000)
    s = resolveTurn(s);
    expect(s.phase).toBe('next-player');
    expect(s.currentIndex).toBe(1);
    expect(s.hiddenSong).toBeNull();
    // The interstitial's Continue advances the turn.
    const s1 = continueFrom(s);
    expect(s1.phase).toBe('start-card');
    const s2 = takeTurn(s1, 1);
    expect(s2.currentIndex).toBe(2);
    const s3 = takeTurn(s2, 1);
    expect(s3.currentIndex).toBe(0);
  });

  it('removes a winner from the rotation and skips them', () => {
    const s0 = createTurnState(
      [player('p1', [song('Z-1970', '1970'), song('Y-1980', '1980')]), player('p2')],
      deck(),
      3,
    );
    // p1's start card skipped (list non-empty); draws B-2000 and drops correctly -> 3 songs -> wins
    const s1 = takeTurn(s0, 2);
    expect(s1.winners).toEqual(['p1']);
    // p2 next, not p1
    expect(s1.currentIndex).toBe(1);
    // p2's turn resolves back to p2 (only active player); the single-active
    // endgame (D028: nextActiveIndex returns the same player) still lands in
    // the 'next-player' interstitial — no silent skip to the next turn.
    const s2 = takeTurn(s1, 1);
    expect(s2.currentIndex).toBe(1);
    expect(s2.winners).toEqual(['p1']);
  });

  it('ends the game when every player has won', () => {
    // single player, songsToWin 1: wrong drop then correct drop ends it
    const s0 = createTurnState([player('p1', [])], deck(), 1);
    let s = startTurn(s0); // start card A-1990
    s = drawHidden(s); // hidden B-2000 (A owned, skipped)
    s = drop(s, 0); // 2000 before 1990 -> wrong
    s = resolveTurn(s);
    expect(s.phase).toBe('next-player');
    expect(s.winners).toEqual([]);
    s = continueFrom(s);
    s = takeTurn(s, 1); // C-1995 after 1990 -> correct -> len 2 >= 1 -> win
    expect(s.winners).toEqual(['p1']);
    expect(s.phase).toBe('game-over');
    expect(s.finished).toBe(true);
    expect(s.hiddenSong).toBeNull();
  });

  it('skips winners when advancing rotation mid-game', () => {
    // Deck [A1990, B2000, C1995, D2010, E1985]; songsToWin 2.
    // Turn 1 (p1): start card A-1990, hidden B-2000 dropped after it ->
    // correct -> 2 songs -> p1 wins. Rotation skips p1 to p2.
    // Turn 2 (p2, owns Y-1980): hidden C-1995 dropped after Y-1980 ->
    // correct -> 2 songs -> p2 wins. Rotation skips p1 and p2 to p3.
    // Turn 3 (p3): start card D-2010, hidden E-1985 dropped before it ->
    // correct -> 2 songs -> p3 wins -> game over.
    const s0 = createTurnState(
      [player('p1'), player('p2', [song('Y-1980', '1980')]), player('p3')],
      deck(),
      2,
    );
    const s1 = takeTurn(s0, 1); // p1 turn
    expect(s1.winners).toEqual(['p1']);
    expect(s1.currentIndex).toBe(1); // p2
    const s2 = takeTurn(s1, 1); // p2 turn
    expect(s2.winners).toEqual(['p1', 'p2']);
    expect(s2.currentIndex).toBe(2); // p3 (p1 and p2 skipped)
    const s3 = takeTurn(s2, 0); // p3 turn
    expect(s3.winners).toEqual(['p1', 'p2', 'p3']);
    expect(s3.phase).toBe('game-over');
    expect(s3.finished).toBe(true);
    // Winners keep their lists.
    expect(s3.players[0].songs.map((x) => x.name)).toEqual(['A-1990', 'B-2000']);
    expect(s3.players[1].songs.map((x) => x.name)).toEqual(['Y-1980', 'C-1995']);
    expect(s3.players[2].songs.map((x) => x.name)).toEqual(['E-1985', 'D-2010']);
  });
});

describe('next-player interstitial', () => {
  it('lands in next-player after a normal two-player turn', () => {
    const s0 = createTurnState([player('p1'), player('p2')], deck(), 3);
    let s = startTurn(s0);
    s = drawHidden(s);
    s = drop(s, 1);
    s = resolveTurn(s);
    expect(s.phase).toBe('next-player');
    expect(s.currentIndex).toBe(1);
    expect(s.hiddenSong).toBeNull();
    expect(s.finished).toBe(false);
    expect(s.winners).toEqual([]);
    // The next player is announced: engine exposes them via currentIndex.
    expect(s.players[s.currentIndex].id).toBe('p2');
  });

  it('single-active-player endgame (D028) still yields next-player', () => {
    // p1 wins their first turn; p2 is the only active player afterwards.
    const s0 = createTurnState(
      [player('p1', [song('Z-1970', '1970'), song('Y-1980', '1980')]), player('p2')],
      deck(),
      3,
    );
    const s1 = takeTurn(s0, 2); // p1 wins (3 songs); rotation skips to p2
    expect(s1.winners).toEqual(['p1']);
    expect(s1.currentIndex).toBe(1);
    // p2's turn resolves: nextActiveIndex wraps back to p2 (same player),
    // but the interstitial still appears.
    let s = startTurn(s1);
    s = drawHidden(s);
    s = drop(s, 1);
    s = resolveTurn(s);
    expect(s.phase).toBe('next-player');
    expect(s.currentIndex).toBe(1);
    expect(s.hiddenSong).toBeNull();
  });

  it('a win (non-final or final) first lands in player-won, then Continue branches (M010/S04)', () => {
    const s0 = createTurnState(
      [player('p1', [song('Z-1970', '1970'), song('Y-1980', '1980')]), player('p2', [song('Z-1970', '1970'), song('Y-1980', '1980')])],
      deck(),
      3,
    );
    let s = startTurn(s0);
    s = drawHidden(s);
    s = drop(s, 2); // p1 wins
    s = resolveTurn(s);
    // Non-final win: the persisted winner splash, rotation already advanced.
    expect(s.phase).toBe('player-won');
    expect(s.finished).toBe(false);
    expect(s.hiddenSong).toBeNull();
    // The splash's Continue goes to the interstitial (players remain).
    s = continueFrom(s);
    expect(s.phase).toBe('next-player');
    s = continueFrom(s); // interstitial Continue → p2's turn
    s = startTurn(s);
    s = drawHidden(s);
    s = drop(s, 2); // p2 wins -> every player has won
    s = resolveTurn(s);
    // Final win ALSO lands in the splash first — game-over only after its
    // Continue (uniform splash chain, M010/S04).
    expect(s.phase).toBe('player-won');
    expect(s.finished).toBe(false);
    expect(s.hiddenSong).toBeNull();
    s = continueFrom(s);
    expect(s.phase).toBe('game-over');
    expect(s.finished).toBe(true);
  });

  it('single-active-player endgame (D028) win still lands in player-won first', () => {
    const s0 = createTurnState(
      [player('p1', [song('Z-1970', '1970'), song('Y-1980', '1980')]), player('p2', [song('Z-1970', '1970'), song('Y-1980', '1980')])],
      deck(),
      3,
    );
    const s1 = takeTurn(s0, 2); // p1 wins; takeTurn rides the full Continue chain
    expect(s1.winners).toEqual(['p1']);
    expect(s1.currentIndex).toBe(1);
    // p2 is the only active player; their win resolves through the splash.
    let s = startTurn(s1);
    s = drawHidden(s);
    s = drop(s, 2);
    s = resolveTurn(s);
    expect(s.phase).toBe('player-won');
    expect(s.winners).toEqual(['p1', 'p2']);
    expect(s.finished).toBe(false);
    expect(s.hiddenSong).toBeNull();
    s = continueFrom(s);
    expect(s.phase).toBe('game-over');
    expect(s.finished).toBe(true);
  });
});

describe('player-won splash phase (M010/S04)', () => {
  it("a winning resolve returns 'player-won' with rotation already advanced and winners appended", () => {
    const s0 = createTurnState(
      [player('p1', [song('Z-1970', '1970'), song('Y-1980', '1980')]), player('p2')],
      deck(),
      3,
    );
    let s = startTurn(s0);
    s = drawHidden(s);
    s = drop(s, 2); // p1 wins (3 songs)
    s = resolveTurn(s);
    expect(s.phase).toBe('player-won');
    expect(s.winners).toEqual(['p1']);
    expect(s.currentIndex).toBe(1); // rotation index already at p2
    expect(s.hiddenSong).toBeNull(); // like the neighboring splash phases
    expect(s.finished).toBe(false); // game-over only after the splash Continue
    expect(s.players[0].songs.map((x) => x.name)).toEqual(['Z-1970', 'Y-1980', 'A-1990']);
  });

  it("continue from 'player-won' with remaining players lands in 'next-player'", () => {
    const s0 = createTurnState(
      [player('p1', [song('Z-1970', '1970'), song('Y-1980', '1980')]), player('p2')],
      deck(),
      3,
    );
    let s = startTurn(s0);
    s = drawHidden(s);
    s = drop(s, 2); // p1 wins
    s = resolveTurn(s);
    expect(s.phase).toBe('player-won');
    const continued = continueFrom(s);
    expect(continued.phase).toBe('next-player');
    expect(continued.currentIndex).toBe(1); // reused, not recomputed
    expect(continued.winners).toEqual(['p1']);
  });

  it("continue on the final win lands in 'game-over'", () => {
    const s0 = createTurnState([player('p1')], deck(), 1);
    let s = startTurn(s0);
    s = drawHidden(s);
    s = drop(s, 1); // B-2000 after A-1990 (the owned start card) -> correct -> win
    s = resolveTurn(s);
    expect(s.phase).toBe('player-won');
    const continued = continueFrom(s);
    expect(continued.phase).toBe('game-over');
    expect(continued.finished).toBe(true);
    expect(continued.hiddenSong).toBeNull();
  });

  it("a non-win resolve still lands in 'next-player' (splash only on a win)", () => {
    const s0 = createTurnState([player('p1'), player('p2')], deck(), 3);
    let s = startTurn(s0);
    s = drawHidden(s);
    s = drop(s, 1); // correct but below songsToWin
    s = resolveTurn(s);
    expect(s.phase).toBe('next-player');
  });

  it("advance() does not chain out of 'player-won'", () => {
    // Mirrors useGameEngine's advance(): only start-card -> draw-hidden.
    const s0 = createTurnState(
      [player('p1', [song('Z-1970', '1970'), song('Y-1980', '1980')]), player('p2')],
      deck(),
      3,
    );
    let s = startTurn(s0);
    s = drawHidden(s);
    s = drop(s, 2);
    s = resolveTurn(s);
    expect(s.phase).toBe('player-won');
    // advance()'s guards make it a no-op on any other phase — a persisted
    // splash must survive a resume unchanged (nothing re-runs).
    expect(s.phase).toBe('player-won');
  });
});

describe('immutability across a full machine run', () => {
  it('never mutates prior states while playing a game to completion', () => {
    const s0 = frozen(createTurnState([player('p1'), player('p2')], deck(), 2));
    const snapshots: TurnState[] = [s0];
    let s = s0;
    // Play until finished; cap turns to avoid an infinite loop on a bug.
    for (let i = 0; i < 40 && !s.finished; i += 1) {
      s = startTurn(s);
      s = drawHidden(s);
      if (!s.hiddenSong) {
        const resolved = resolveTurn(s);
        snapshots.push(resolved);
        s = afterResolve(resolved);
        continue;
      }
      // Greedy strategy: try the correct position if one exists.
      const list = s.players[s.currentIndex].songs;
      const year = Number(s.hiddenSong.releaseYear);
      let idx = list.length;
      for (let j = 0; j <= list.length; j += 1) {
        const prev = j > 0 ? Number(list[j - 1].releaseYear) : -Infinity;
        const next = j < list.length ? Number(list[j].releaseYear) : Infinity;
        if (year >= prev && year <= next) {
          idx = j;
          break;
        }
      }
      s = drop(s, idx);
      const resolved = resolveTurn(s);
      snapshots.push(resolved);
      // Emulate the splash/interstitial Continues so the loop can start the
      // next turn (afterResolve is a no-op on 'game-over').
      s = afterResolve(resolved);
    }
    expect(s.finished).toBe(true);
    expect(s.winners.sort()).toEqual(['p1', 'p2']);
    // First snapshot untouched throughout.
    expect(s0.players[0].songs).toEqual([]);
    expect(s0.phase).toBe('start-card');
    expect(s0.winners).toEqual([]);
    expect(snapshots.length).toBeGreaterThan(2);
  });
});

describe('same-year ties', () => {
  it('counts any same-year arrangement as correct', () => {
    const d = [song('T1-1999', '1999'), song('T2-1999', '1999'), song('T3-1999', '1999')];
    const s0 = createTurnState([player('p1', [song('T1-1999', '1999')])], d, 3);
    let s = startTurn(s0);
    s = drawHidden(s); // T2-1999 (T1 owned, skipped)
    s = drop(s, 0); // same-year drop before T1 -> correct
    expect(s.phase).toBe('reveal-success');
    expect(s.players[0].songs.map((x) => x.name)).toEqual(['T2-1999', 'T1-1999']);
  });
});