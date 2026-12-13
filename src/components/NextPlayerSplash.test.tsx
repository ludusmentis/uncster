/**
 * Tests for NextPlayerSplash (M010 / S03, T04) — the next-player
 * interstitial: announces the next player with an accessible
 * alertdialog mirroring TurnResultOverlay, and Continue fires the
 * callback (start the announced player's turn).
 */

import { describe, expect, it, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import NextPlayerSplash from './NextPlayerSplash';

describe('NextPlayerSplash', () => {
  it('renders the player name and the accessible alertdialog', () => {
    const root = TestRenderer.create(
      <NextPlayerSplash playerName="Zeta" onContinue={() => {}} />,
    );
    expect(JSON.stringify(root.toJSON())).toContain('Next Player: Zeta');
    const dialogs = root.root.findAll((n) => n.props.role === 'alertdialog');
    expect(dialogs).toHaveLength(1);
    expect(dialogs[0].props).toMatchObject({
      'aria-modal': true,
      'aria-label': 'Next Player: Zeta',
    });
  });

  it('Continue fires the onContinue callback', () => {
    const onContinue = vi.fn();
    const root = TestRenderer.create(
      <NextPlayerSplash playerName="Zeta" onContinue={onContinue} />,
    );
    const btn = root.root.findByProps({ className: 'btn' });
    act(() => {
      (btn.props as { onClick: (e: unknown) => void }).onClick({});
    });
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  it('does not render on its own for reveal or game-over phases (no song payload)', () => {
    // The splash is phase-driven in Game.tsx; structurally it carries no
    // song reveal payload and no outcome — only the name + Continue.
    const root = TestRenderer.create(
      <NextPlayerSplash playerName="Solo" onContinue={() => {}} />,
    );
    const json = JSON.stringify(root.toJSON());
    expect(json).not.toContain('turn-result-song');
    expect(json).not.toContain('Correct!');
    expect(json).not.toContain('Wrong!');
  });
});
