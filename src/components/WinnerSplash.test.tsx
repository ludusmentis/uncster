/**
 * Tests for WinnerSplash (M010 / S04, T02) — the winner celebration
 * splash: announces the just-won player with an accessible alertdialog
 * mirroring NextPlayerSplash, shows the songsToWin subtitle, and
 * Continue fires the callback (advance the splash chain).
 */

import { describe, expect, it, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import WinnerSplash from './WinnerSplash';

describe('WinnerSplash', () => {
  it('renders "<name> wins!" and the accessible alertdialog', () => {
    const root = TestRenderer.create(
      <WinnerSplash playerName="Zeta" songsToWin={5} onContinue={() => {}} />,
    );
    expect(JSON.stringify(root.toJSON())).toContain('Zeta wins!');
    const dialogs = root.root.findAll((n) => n.props.role === 'alertdialog');
    expect(dialogs).toHaveLength(1);
    expect(dialogs[0].props).toMatchObject({
      'aria-modal': true,
      'aria-label': 'Zeta wins!',
    });
  });

  it('renders the "All <songsToWin> songs collected" subtitle', () => {
    const root = TestRenderer.create(
      <WinnerSplash playerName="Zeta" songsToWin={7} onContinue={() => {}} />,
    );
    expect(JSON.stringify(root.toJSON())).toContain('All 7 songs collected');
  });

  it('Continue fires the onContinue callback', () => {
    const onContinue = vi.fn();
    const root = TestRenderer.create(
      <WinnerSplash playerName="Zeta" songsToWin={5} onContinue={onContinue} />,
    );
    const btn = root.root.findByProps({ className: 'btn' });
    act(() => {
      (btn.props as { onClick: (e: unknown) => void }).onClick({});
    });
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  it('carries no chronology list and no cover montage (D029)', () => {
    const root = TestRenderer.create(
      <WinnerSplash playerName="Solo" songsToWin={3} onContinue={() => {}} />,
    );
    const json = JSON.stringify(root.toJSON());
    expect(json).not.toContain('turn-result-song');
    expect(json).not.toContain('turn-result-cover');
  });
});
