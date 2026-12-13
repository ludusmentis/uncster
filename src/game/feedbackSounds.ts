/**
 * Synthesized drop feedback sounds (M011 / S03, T1).
 *
 * Dependency-free Web Audio feedback for drop reveals (D032):
 * - reveal-success → rising "ta-da" arpeggio (3 short ascending tones).
 * - reveal-fail → descending "womp womp" glissando (two downward sweeps).
 *
 * Triggers are restricted to reveal-success / reveal-fail (D033) — the
 * caller (Game.tsx) owns the trigger points. Per D013, audio is
 * fire-and-forget: every Web Audio API access is wrapped in try/catch and
 * failures only console.warn — playFeedback never throws and never blocks
 * the drop.
 */

/** One scheduled note in a feedback sequence. */
export interface ToneNote {
  /** Start offset in seconds from the sequence start. */
  start: number;
  /** Tone duration in seconds. */
  duration: number;
  /** Starting frequency in Hz (may ramp down for glissandi). */
  freq: number;
  /** Optional end frequency for a downward/upward sweep. */
  endFreq?: number;
  /** Oscillator type (default 'sine'). */
  type?: OscillatorType;
}

const SEQUENCE_SUCCESS: ToneNote[] = [
  { start: 0, duration: 0.14, freq: 523.25 }, // C5
  { start: 0.15, duration: 0.14, freq: 659.25 }, // E5
  { start: 0.3, duration: 0.22, freq: 783.99 }, // G5
];

const SEQUENCE_FAIL: ToneNote[] = [
  { start: 0, duration: 0.35, freq: 311.13, endFreq: 196, type: 'sawtooth' }, // Eb4 → G3
  { start: 0.45, duration: 0.45, freq: 277.18, endFreq: 146.83, type: 'sawtooth' }, // C#4 → D3
];

const GAIN = 0.15;

let ctx: AudioContext | null = null;

/** Low-level tone player — exposed so tests can assert sequences cleanly. */
export function playToneSequence(audioCtx: AudioContext, notes: ToneNote[]): void {
  const now = audioCtx.currentTime;
  for (const note of notes) {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = note.type ?? 'sine';
    const t0 = now + note.start;
    osc.frequency.setValueAtTime(note.freq, t0);
    if (note.endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(note.endFreq, t0 + note.duration);
    }
    gain.gain.setValueAtTime(GAIN, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + note.duration);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(t0);
    osc.stop(t0 + note.duration);
  }
}

/**
 * Play reveal feedback: true → ascending ta-da, false → descending womp womp.
 * Lazily creates/resumes a shared AudioContext on the first call; never throws.
 */
export function playFeedback(correct: boolean): void {
  try {
    if (!ctx) {
      ctx = new AudioContext();
    }
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        /* log-and-continue */
      });
    }
    playToneSequence(ctx, correct ? SEQUENCE_SUCCESS : SEQUENCE_FAIL);
  } catch (err) {
    console.warn('[feedbackSounds] audio feedback unavailable:', err);
  }
}

/** Test hook: drop the cached context so a stubbed factory can be injected. */
export function resetFeedbackAudioForTests(): void {
  ctx = null;
}
