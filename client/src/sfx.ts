// Tiny synthesized sound effects (WebAudio) — no audio files to download.
import { storage } from './socket';

const MUTE_KEY = 'flag.muted';
let ctx: AudioContext | null = null;
let muted = storage.get(MUTE_KEY) === '1';
const listeners = new Set<(m: boolean) => void>();

// Browsers only allow audio after a user gesture; unlock on the first tap/click/key.
function unlock() {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    /* no audio support */
  }
}
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });
}

function tone(freq: number, at: number, dur: number, type: OscillatorType = 'sine', vol = 0.18, slideTo?: number) {
  if (!ctx) return;
  const t = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

const SOUNDS = {
  reveal: () => tone(520, 0, 0.12, 'triangle', 0.12, 880),
  correct: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.07, 0.18, 'triangle', 0.16)),
  close: () => (tone(440, 0, 0.1, 'square', 0.06), tone(494, 0.1, 0.12, 'square', 0.06)),
  wrong: () => tone(200, 0, 0.18, 'sawtooth', 0.06, 140),
  otherGuessed: () => tone(988, 0, 0.12, 'sine', 0.1),
  hint: () => (tone(660, 0, 0.1, 'sine', 0.1), tone(880, 0.08, 0.14, 'sine', 0.1)),
  tick: () => tone(1200, 0, 0.04, 'square', 0.05),
  roundStart: () => (tone(392, 0, 0.12, 'triangle', 0.12), tone(587, 0.12, 0.18, 'triangle', 0.12)),
  roundEnd: () => tone(330, 0, 0.3, 'triangle', 0.12, 247),
  gameOver: () => [784, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.14, 0.22, 'triangle', 0.15)),
  join: () => tone(700, 0, 0.08, 'sine', 0.08),
};

export type Sound = keyof typeof SOUNDS;

export function play(s: Sound) {
  if (muted || !ctx || ctx.state !== 'running') return;
  try {
    SOUNDS[s]();
  } catch {
    /* ignore */
  }
}

export const isMuted = () => muted;
export function setMuted(m: boolean) {
  muted = m;
  storage.set(MUTE_KEY, m ? '1' : '0');
  listeners.forEach((l) => l(m));
}
export function onMuteChange(l: (m: boolean) => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}
