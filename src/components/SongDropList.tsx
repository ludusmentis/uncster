/**
 * SongDropList (M010 / S01, T01) — button-based hidden-song placement.
 *
 * Replaces the M007 pointer-drag placement (flaky on touch/desktop) with
 * explicit ▲/▼/✓ buttons on the hidden song's ? box. The box itself
 * repositions within the list: it starts at the top (candidateIndex 0),
 * ▲/▼ relocate it one row at a time (aria-disabled at the bounds, never
 * `disabled` so the buttons stay focusable), and ✓ submits at the current
 * candidate index through the unchanged engine `place` path.
 *
 * MEM092 fairness: the hidden box carries only the `?` glyph and the
 * opaque `data-hidden-id` — zero song metadata in the DOM.
 */

import { useCallback, useState } from 'react';
import type { ReactNode } from 'react';
import type { TurnSong } from '../game/turnEngine';
import { songKey } from '../game/deck';

interface SongDropListProps {
  /** The player's ordered songs (including the start card, if any). */
  songs: TurnSong[];
  /** Opaque handle id for the hidden song (null when not placing). */
  hiddenId: string | null;
  /** Placement callback: insert the hidden song at `index` (runs the judgment). */
  onPlace: (index: number) => void;
}

export default function SongDropList({
  songs,
  hiddenId,
  onPlace,
}: SongDropListProps): JSX.Element {
  // MEM042 (StrictMode double-invoke): derive the reset from hiddenId
  // during render rather than relying on a lazy initializer, so a new
  // hidden song always starts at the top regardless of render timing.
  const [candidate, setCandidate] = useState<{ id: string | null; index: number }>(() => ({
    id: hiddenId,
    index: 0,
  }));
  const candidateIndex =
    candidate.id === hiddenId
      ? Math.min(candidate.index, songs.length)
      : 0;
  const setCandidateIndex = useCallback(
    (index: number) => setCandidate({ id: hiddenId, index }),
    [hiddenId],
  );

  const max = songs.length;

  // Game rows (M008 / S02-T2): year is the FIRST, prominently large
  // column; no ordinal numbering. Cover art when available, 🎵 fallback
  // otherwise.
  const row = (song: TurnSong, index: number): ReactNode => (
    <li key={`${songKey(song)}-${index}`} className="track-item game-list-row">
      <span className="game-year-large">{song.releaseYear ?? '—'}</span>
      {song.coverUrl ? (
        <img src={song.coverUrl} alt="" loading="lazy" className="track-cover" />
      ) : (
        <span aria-hidden="true" className="track-cover-placeholder">🎵</span>
      )}
      <div className="track-info">
        <p className="track-title">{song.name}</p>
        <p className="track-artist">{song.artist ?? '—'}</p>
      </div>
    </li>
  );

  const hiddenSlot = (
    <li
      key="hidden-slot"
      className="game-hidden-slot"
      data-hidden-id={hiddenId ?? undefined}
      data-candidate-index={candidateIndex}
      aria-label={`Hidden song — placement position ${candidateIndex} of ${max}`}
    >
      <div className="game-hidden-body">
        <span className="game-hidden-glyph" aria-hidden="true">?</span>
        <span className="game-hidden-controls">
          <button
            type="button"
            className="game-place-btn"
            aria-label="Move hidden song up one position"
            aria-disabled={candidateIndex === 0}
            onClick={() => setCandidateIndex(Math.max(0, candidateIndex - 1))}
          >
            ▲
          </button>
          <button
            type="button"
            className="game-place-btn"
            aria-label="Move hidden song down one position"
            aria-disabled={candidateIndex === max}
            onClick={() => setCandidateIndex(Math.min(max, candidateIndex + 1))}
          >
            ▼
          </button>
          <button
            type="button"
            className="game-place-btn game-place-btn--submit"
            aria-label={`Place hidden song at position ${candidateIndex}`}
            onClick={() => onPlace(candidateIndex)}
          >
            ✓
          </button>
        </span>
      </div>
    </li>
  );

  // Splice render: the hidden slot occupies list position candidateIndex,
  // so onPlace(candidateIndex) inserts at the visually shown position.
  const children: ReactNode[] = [];
  if (hiddenId !== null) {
    songs.forEach((song, i) => {
      if (i === candidateIndex) children.push(hiddenSlot);
      children.push(row(song, i));
    });
    if (candidateIndex === max) children.push(hiddenSlot);
  } else {
    songs.forEach((song, i) => children.push(row(song, i)));
  }

  return (
    <ol className="track-list game-list song-drop-list">
      {children}
    </ol>
  );
}
