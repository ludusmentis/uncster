/**
 * NextPlayerSplash (M010 / S03, T04) — the next-player interstitial.
 *
 * Rendered by the game view while the engine is in the 'next-player'
 * phase: a full-screen splash announcing whose turn comes next. The
 * next turn (start card + hidden draw + audio) only starts after this
 * splash's Continue (MEM105/108).
 *
 * Accessibility mirrors TurnResultOverlay: role="alertdialog" +
 * aria-modal so screen readers announce the interstitial.
 */

interface NextPlayerSplashProps {
  /** Name of the player whose turn is next. */
  playerName: string;
  /** Continue: start the announced player's turn. */
  onContinue: () => void;
}

export default function NextPlayerSplash({
  playerName,
  onContinue,
}: NextPlayerSplashProps): JSX.Element {
  return (
    <div className="turn-result-backdrop">
      <div
        role="alertdialog"
        aria-modal={true}
        aria-label={`Next Player: ${playerName}`}
        className="turn-result-overlay turn-result-overlay--next-player"
      >
        <h2 className="turn-result-heading">
          Next Player: {playerName}
        </h2>
        <button className="btn" onClick={onContinue}>
          Continue
        </button>
      </div>
    </div>
  );
}
