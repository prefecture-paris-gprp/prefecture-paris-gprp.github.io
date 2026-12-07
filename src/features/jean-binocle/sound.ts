// Sons de l'opération (désactivables) : bips synthétisés, aucune ressource externe.
let ctx: AudioContext | null = null;
const KEY = 'jb-sound';
export function soundOn(): boolean { try { return localStorage.getItem(KEY) !== '0'; } catch { return true; } }
export function setSoundOn(on: boolean) { try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* indisponible */ } if (!on) stopSpeech(); }

type Kind = 'click' | 'ok' | 'ko' | 'item' | 'glitch' | 'ring' | 'chapter' | 'type';
const SEQ: Record<Kind, [number, number, OscillatorType][]> = {
  click: [[880, 0.04, 'square']],
  type: [[1400, 0.015, 'square']],
  ok: [[660, 0.09, 'sine'], [990, 0.14, 'sine']],
  ko: [[220, 0.12, 'sawtooth'], [160, 0.18, 'sawtooth']],
  item: [[523, 0.08, 'triangle'], [659, 0.08, 'triangle'], [784, 0.16, 'triangle']],
  glitch: [[90, 0.05, 'sawtooth'], [1800, 0.03, 'square'], [60, 0.08, 'sawtooth'], [2400, 0.02, 'square'], [120, 0.1, 'sawtooth']],
  ring: [[440, 0.4, 'sine'], [0, 0.2, 'sine'], [440, 0.4, 'sine']],
  chapter: [[196, 0.25, 'triangle'], [262, 0.25, 'triangle'], [392, 0.5, 'triangle']],
};

export function play(kind: Kind) {
  if (!soundOn()) return;
  try {
    ctx ??= new AudioContext();
    let t = ctx.currentTime;
    for (const [f, d, type] of SEQ[kind]) {
      if (f > 0) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = type; o.frequency.value = f;
        g.gain.setValueAtTime(0.06, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
        o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + d);
      }
      t += d;
    }
  } catch { /* audio indisponible */ }
}

/** Voix synthétique (messagerie vocale) ; renvoie false si indisponible. */
export function speak(text: string, onEnd?: () => void): boolean {
  if (!soundOn() || typeof speechSynthesis === 'undefined') return false;
  stopSpeech();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'fr-FR'; u.rate = 1.05; u.pitch = 1.1;
  if (onEnd) u.onend = onEnd;
  speechSynthesis.speak(u);
  return true;
}
export function stopSpeech() { try { if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel(); } catch { /* rien */ } }
