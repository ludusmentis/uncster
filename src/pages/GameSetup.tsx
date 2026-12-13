import { useEffect, useState } from 'react';
import { navigate } from '../routing';
import { fetchPlaylist, type SpotifyPlaylist } from '../api/playlists';
import {
  DEFAULT_SONGS_TO_WIN,
  HARD_MODE_EXTRA,
  addPlayer,
  removePlayer,
  setSongsToWin,
  isShortPlaylist,
  totalSongsNeeded,
  validateStart,
  type GameConfig,
  type SetupState,
} from '../game/setupLogic';
import { loadSetupState, saveSetupState, setPendingGameConfig } from '../game/setupStore';
import { fetchAllPlaylistTracks } from '../api/tracks';
import { songKey } from '../game/deck';

/**
 * Game setup view (M004 / S03, T5 — D010 / MEM038): full setup surface at
 * /setup/:playlistId. The playlist id comes from the route (shareable URL,
 * no nav params); metadata (name + tracks.total) is fetched here via one
 * GET /v1/playlists/{id} with an abort-on-unmount gate (P002 / MEM010
 * loading / error-retryable / loaded shape).
 *
 * SetupState hydrates from localStorage per playlist and persists on every
 * change; the Start Game handoff goes through the shared module slot
 * (setPendingGameConfig), never URL params (D010).
 */
export default function GameSetup({ id }: { id: string }): JSX.Element {
  // Playlist metadata: loading / error-retryable / loaded (P002 / MEM010).
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [playlist, setPlaylist] = useState<SpotifyPlaylist | null>(null);
  // Deduplicated song count (M011 / S01): playlists can repeat a song, and
  // the short-playlist math must count unique song identities, not raw
  // tracks.total rows. Null until the track fetch resolves (or on failure —
  // log-and-continue, falling back to tracks.total per the hint rule).
  const [uniqueTracks, setUniqueTracks] = useState<number | null>(null);

  // Setup state: hydrated per playlist from localStorage on first render.
  const [state, setState] = useState<SetupState>(() => loadSetupState(id));
  const [playerName, setPlayerName] = useState('');
  const [hardMode, setHardMode] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [winReason, setWinReason] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    fetchPlaylist(id, controller.signal)
      .then((meta) => {
        setPlaylist(meta);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        console.error('[setup] failed to load playlist metadata', err);
        setError(
          err instanceof Error
            ? err.message
            : 'Failed to load playlist.',
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [id, retryCount]);

  // Fetch all tracks to count unique song identities (M011 / S01). Never
  // blocks the form: while loading or on failure the warning math falls
  // back to the raw tracks.total.
  useEffect(() => {
    const controller = new AbortController();
    setUniqueTracks(null);
    fetchAllPlaylistTracks(id, controller.signal)
      .then((items) => {
        const keys = new Set<string>();
        for (const item of items) {
          const track = item.item;
          if (track) {
            keys.add(songKey({ name: track.name, uri: track.uri, linked_from: (track as { linked_from?: { uri: string } | null }).linked_from }));
          }
        }
        if (!controller.signal.aborted) setUniqueTracks(keys.size);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        console.warn('[setup] failed to count unique tracks; falling back to tracks.total', err);
      });
    return () => controller.abort();
  }, [id]);

  const updateState = (next: SetupState): void => {
    setState(next);
    saveSetupState(id, next);
  };

  const handleAddPlayer = (): void => {
    const result = addPlayer(state, playerName, hardMode);
    if (result.error) {
      setAddError(result.error);
      return;
    }
    setAddError(null);
    setPlayerName('');
    setHardMode(false);
    updateState(result.state);
  };

  const handleSongsToWin = (raw: string): void => {
    const value = Number(raw);
    const result = setSongsToWin(state, value);
    setWinReason(result.reason);
    if (!result.reason) {
      updateState(result.state);
    }
  };

  const totalTracks = playlist?.tracks?.total ?? null;
  // Prefer the deduplicated count once known; fall back to raw total.
  const countedTracks = uniqueTracks ?? totalTracks;
  const short =
    countedTracks !== null && isShortPlaylist(state, countedTracks);
  // validateStart also uses the deduplicated count (M011 / S01): a
  // playlist with duplicate rows has fewer startable songs than
  // tracks.total suggests, so the start gate must not overcount.
  const startBlocked = validateStart(state, countedTracks ?? 0);

  const handleStart = (): void => {
    const config: GameConfig = {
      playlistId: id,
      playlistName: playlist?.name ?? '',
      players: state.players,
      songsToWin: state.songsToWin,
    };
    setPendingGameConfig(config);
    navigate('/game');
  };

  return (
    <main className="page">
      <p className="back-row">
        <button
          className="btn"
          onClick={() => navigate(`/playlist/${encodeURIComponent(id)}`)}
        >
          ← Back to playlist
        </button>
      </p>
      <h1 className="neon-heading">Game setup</h1>

      {loading ? (
        <p role="status">Loading playlist…</p>
      ) : error ? (
        <section role="alert" className="alert">
          <p>{error}</p>
          <button className="btn" onClick={() => setRetryCount((n) => n + 1)}>
            Try again
          </button>
        </section>
      ) : (
        <p>
          Playlist:{' '}
          <strong>{playlist?.name ?? id}</strong>
          {totalTracks !== null && (
            <span className="neon-text-muted"> ({totalTracks} tracks)</span>
          )}
        </p>
      )}

      <section className="setup-section">
            <h2>Players</h2>
            <div className="setup-add-row">
              <label className="sr-only" htmlFor="player-name">Player name</label>
              <input
                id="player-name"
                className="field"
                type="text"
                value={playerName}
                placeholder="Player name"
                onChange={(e) => {
                  setPlayerName(e.target.value);
                  setAddError(null);
                }}
              />
              <label className="setup-hard-mode" htmlFor="player-hard-mode">
                <input
                  id="player-hard-mode"
                  type="checkbox"
                  checked={hardMode}
                  onChange={(e) => setHardMode(e.target.checked)}
                />
                {' '}Hard mode (+{HARD_MODE_EXTRA} songs)
              </label>
              <button className="btn" onClick={handleAddPlayer}>
                Add
              </button>
            </div>
            {addError && (
              <p role="alert" className="alert-inline">{addError}</p>
            )}
            <ul className="setup-players">
              {state.players.map((player) => (
                <li key={player.id} className="setup-player">
                  <span>
                    {player.hardMode ? <span aria-label="hard mode">💀 </span> : null}
                    {player.name}
                  </span>
                  <button
                    className="btn"
                    onClick={() => updateState(removePlayer(state, player.id))}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section className="setup-section">
            <h2>Win condition</h2>
            <div className="setup-add-row">
              <label htmlFor="songs-to-win">Songs to win</label>
              <input
                id="songs-to-win"
                className="field field--num"
                type="number"
                min={1}
                max={15}
                step={1}
                defaultValue={state.songsToWin || DEFAULT_SONGS_TO_WIN}
                onChange={(e) => handleSongsToWin(e.target.value)}
              />
            </div>
            {winReason && (
              <p role="alert" className="alert-inline">{winReason}</p>
            )}
          </section>

      {short && (
        <section role="alert" className="alert alert--warning">
          <p>
            Heads up: this playlist has {countedTracks} unique tracks, but{' '}
            {totalSongsNeeded(state)} song{totalSongsNeeded(state) === 1 ? '' : 's'}{' '}
            could be needed to fill every win condition (hard-mode players
            count {HARD_MODE_EXTRA} extra). Songs may repeat —
            you can still start if you're okay with that.
          </p>
        </section>
      )}

      <p>
        <button
          className="btn btn-primary"
          disabled={startBlocked !== null}
          onClick={handleStart}
        >
          🎮 Start Game
        </button>
      </p>
      {startBlocked && <p className="neon-text-muted">{startBlocked}</p>}
    </main>
  );
}
