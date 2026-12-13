/**
 * WinnerSplash (M010 / S04, T02) — the winner celebration splash.
 *
 * Rendered by the game view while the engine is in the 'player-won'
 * phase: a full-screen splash announcing the player who just reached
 * the winning song count. Continue advances the uniform splash chain
 * to the next-player interstitial, or the podium once every player
 * has won (M010/S04 T01 engine branch). No chronology list and no
 * cover montage here — D029 keeps the celebration minimal.
 *
 * Accessibility mirrors NextPlayerSplash / TurnResultOverlay:
 * role="alertdialog" + aria-modal so screen readers announce it.
 */

interface WinnerSplashProps {
  /** Name of the player who just won. */
  playerName: string;
  /** Songs needed to win — shown in the subtitle. */
  songsToWin: number;
  /** Continue: advance to next-player or game-over. */
  onContinue: () => void;
}

export default function WinnerSplash({
  playerName,
  songsToWin,
  onContinue,
}: WinnerSplashProps): JSX.Element {
  return (
    <div className="turn-result-backdrop">
      <div
        role="alertdialog"
        aria-modal={true}
        aria-label={`${playerName} wins!`}
        className="turn-result-overlay turn-result-overlay--winner"
      >
        <h2 className="turn-result-heading">{playerName} wins!</h2>
        <p className="turn-result-hint">{`All ${songsToWin} songs collected`}</p>
        <button className="btn" onClick={onContinue}>
          Continue
        </button>
      </div>
    </div>
  );
}
