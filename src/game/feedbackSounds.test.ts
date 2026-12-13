/**
 * Tests for src/game/feedbackSounds.ts (M011 / S03, T1).
 *
 * jsdom has no real AudioContext, so vi.stubGlobal installs a recording
 * stub constructor BEFORE the module under test is dynamically imported.
 * Each test resets the module-level cached context via
 * resetFeedbackAudioForTests so the next call uses the fresh stub.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface RecordedOscillator {
  type: string;
  startValue: number;
  endValue: number;
  startTime: number;
  stopTime: number;
}

interface RecordingContext {
  state: AudioContextState;
  currentTime: number;
  destination: object;
  resume: ReturnType<typeof vi.fn>;
  oscillators: RecordedOscillator[];
  createOscillator: () => {
    type: OscillatorType;
    frequency: {
      setValueAtTime: (v: number, t: number) => void;
      exponentialRampToValueAtTime: (v: number, t: number) => void;
    };
    connect: (dest: unknown) => unknown;
    start: (t: number) => void;
    stop: (t: number) => void;
  };
  createGain: () => {
    gain: {
      setValueAtTime: (v: number, t: number) => void;
      exponentialRampToValueAtTime: (v: number, t: number) => void;
    };
    connect: (dest: unknown) => unknown;
  };
}

function makeStubFactory() {
  const created: RecordingContext[] = [];
  const stubFactory = vi.fn(() => {
    const ctx: RecordingContext = {
      state: 'suspended',
      currentTime: 0,
      destination: {},
      resume: vi.fn(() => {
        ctx.state = 'running';
        return Promise.resolve();
      }),
      oscillators: [],
      createOscillator: () => {
        const osc = {
          type: 'sine' as OscillatorType,
          startValue: 0,
          endValue: 0,
          startTime: 0,
          stopTime: 0,
          frequency: {
            setValueAtTime: (v: number) => {
              osc.startValue = v;
            },
            exponentialRampToValueAtTime: (v: number) => {
              osc.endValue = v;
            },
          },
          connect: (dest: unknown) => dest,
          start: (t: number) => {
            osc.startTime = t;
          },
          stop: (t: number) => {
            osc.stopTime = t;
          },
        };
        ctx.oscillators.push(osc);
        return osc;
      },
      createGain: () => ({
        gain: {
          setValueAtTime: () => {},
          exponentialRampToValueAtTime: () => {},
        },
        connect: () => null,
      }),
    };
    created.push(ctx);
    return ctx;
  });
  return { stubFactory: stubFactory as unknown as typeof AudioContext, created };
}

describe('feedbackSounds', () => {
  let mod: typeof import('./feedbackSounds');
  let created: RecordingContext[];

  beforeEach(async () => {
    // Reset any cached context from a previous run before re-stubbing.
    if (mod) mod.resetFeedbackAudioForTests();
    const { stubFactory, created: c } = makeStubFactory();
    created = c;
    vi.stubGlobal('AudioContext', stubFactory);
    // Import after stubbing so `new AudioContext()` inside the module hits the stub.
    mod = await import('./feedbackSounds');
  });

  afterEach(() => {
    mod.resetFeedbackAudioForTests();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('plays an ascending tone sequence for correct=true', () => {
    mod.playFeedback(true);
    const ctx = created[0];
    expect(ctx.oscillators.length).toBeGreaterThanOrEqual(3);
    const freqs = ctx.oscillators.map((o) => o.startValue);
    expect(freqs).toEqual([...freqs].sort((a, b) => a - b));
    // ascending: strictly rising
    for (let i = 1; i < freqs.length; i += 1) expect(freqs[i]).toBeGreaterThan(freqs[i - 1]);
  });

  it('plays a descending sequence for correct=false', () => {
    mod.playFeedback(false);
    const ctx = created[0];
    expect(ctx.oscillators.length).toBeGreaterThanOrEqual(2);
    const freqs = ctx.oscillators.map((o) => o.startValue);
    for (let i = 1; i < freqs.length; i += 1) expect(freqs[i]).toBeLessThan(freqs[i - 1]);
    // glissando sweeps ramp downward too
    for (const o of ctx.oscillators) {
      expect(o.endValue).toBeLessThan(o.startValue);
    }
  });

  it('reuses the same AudioContext on the second playFeedback call', () => {
    mod.playFeedback(true);
    mod.playFeedback(false);
    expect(created.length).toBe(1);
  });

  it('warns and does not throw when the context factory throws (D013)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mod.resetFeedbackAudioForTests();
    vi.stubGlobal(
      'AudioContext',
      vi.fn(() => {
        throw new Error('no audio');
      }) as unknown as typeof AudioContext,
    );
    const fresh = await import('./feedbackSounds');
    expect(() => fresh.playFeedback(true)).not.toThrow();
    expect(warn).toHaveBeenCalled();
  });
});
