/**
 * Zero-asset retro comedy SFX, synthesized with Web Audio oscillators and noise buffers (no audio files).
 * Contract cues (device_payload.sfx_cue): applause, rimshot, groan_horn, crickets, gong.
 * Arcade UI cues: blip (focus move), select (button press), coin (START).
 * Browsers block audio until a user gesture: call unlockAudio() from a click / keydown first.
 */
import type { SfxCue } from "./contracts";

export type UiCue = "blip" | "select" | "coin";

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;
let muted = false;

export function isAudioUnlocked(): boolean {
  return ctx?.state === "running";
}

export function isMuted(): boolean {
  return muted;
}

export function setMuted(next: boolean): void {
  muted = next;
  if (master && ctx) master.gain.setTargetAtTime(next ? 0 : 0.85, ctx.currentTime, 0.02);
}

export async function unlockAudio(): Promise<boolean> {
  if (typeof window === "undefined" || typeof window.AudioContext !== "function") return false;
  if (!ctx) {
    ctx = new window.AudioContext();
    const compressor = ctx.createDynamicsCompressor();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.85;
    master.connect(compressor);
    compressor.connect(ctx.destination);
  }
  if (ctx.state !== "running") await ctx.resume().catch(() => undefined);
  return ctx.state === "running";
}

function noiseBuffer(audio: AudioContext): AudioBuffer {
  if (!noise) {
    noise = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  }
  return noise;
}

function envelope(audio: AudioContext, out: AudioNode, t: number, peak: number, attack: number, decay: number): GainNode {
  const gain = audio.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(peak, t + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  gain.connect(out);
  return gain;
}

function noiseHit(audio: AudioContext, out: AudioNode, t: number, filter: BiquadFilterType, hz: number, peak: number, decay: number, q = 0.8): void {
  const src = audio.createBufferSource();
  src.buffer = noiseBuffer(audio);
  const biquad = audio.createBiquadFilter();
  biquad.type = filter;
  biquad.frequency.value = hz;
  biquad.Q.value = q;
  src.connect(biquad);
  biquad.connect(envelope(audio, out, t, peak, 0.004, decay));
  src.start(t, Math.random() * 1.5, decay + 0.05);
}

function tone(audio: AudioContext, out: AudioNode, t: number, type: OscillatorType, from: number, to: number, peak: number, decay: number): void {
  const osc = audio.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(to, t + decay * 0.8);
  osc.connect(envelope(audio, out, t, peak, 0.005, decay));
  osc.start(t);
  osc.stop(t + decay + 0.05);
}

const SYNTHS: Record<SfxCue | UiCue, (audio: AudioContext, out: AudioNode, t: number) => void> = {
  applause(audio, out, t) {
    const bed = audio.createBufferSource();
    bed.buffer = noiseBuffer(audio);
    bed.loop = true;
    const band = audio.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 2200;
    band.Q.value = 0.5;
    const gain = audio.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.22, t + 0.25);
    gain.gain.setValueAtTime(0.22, t + 2.0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 2.9);
    bed.connect(band).connect(gain).connect(out);
    bed.start(t);
    bed.stop(t + 3);
    for (let i = 0; i < 70; i += 1) {
      noiseHit(audio, out, t + Math.random() * 2.6, "bandpass", 900 + Math.random() * 1800, 0.35 + Math.random() * 0.3, 0.03 + Math.random() * 0.03, 1.2);
    }
  },
  rimshot(audio, out, t) {
    tone(audio, out, t, "sine", 230, 120, 0.9, 0.22); // ba
    noiseHit(audio, out, t, "bandpass", 1800, 0.4, 0.12, 1);
    tone(audio, out, t + 0.17, "sine", 160, 70, 0.95, 0.3); // dum
    noiseHit(audio, out, t + 0.4, "highpass", 7500, 0.55, 1.1, 0.7); // tss
  },
  groan_horn(audio, out, t) {
    const notes = [196, 185, 174.6, 164.8];
    notes.forEach((hz, i) => {
      const start = t + i * 0.42;
      const length = i === notes.length - 1 ? 1.4 : 0.36;
      const osc = audio.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(hz * 1.01, start);
      osc.frequency.linearRampToValueAtTime(hz * 0.97, start + length);
      const filter = audio.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(450, start);
      filter.frequency.linearRampToValueAtTime(1500, start + 0.12);
      filter.frequency.linearRampToValueAtTime(650, start + length);
      if (i === notes.length - 1) {
        const lfo = audio.createOscillator();
        const depth = audio.createGain();
        lfo.frequency.value = 5.5;
        depth.gain.value = 22;
        lfo.connect(depth).connect(osc.detune);
        lfo.start(start + 0.3);
        lfo.stop(start + length + 0.1);
      }
      osc.connect(filter).connect(envelope(audio, out, start, 0.32, 0.03, length));
      osc.start(start);
      osc.stop(start + length + 0.1);
    });
  },
  crickets(audio, out, t) {
    for (const [hz, offset] of [[4600, 0], [4250, 0.27]] as const) {
      for (let group = 0; group < 5; group += 1) {
        const start = t + offset + group * 0.62 + Math.random() * 0.05;
        for (let pulse = 0; pulse < 3; pulse += 1) {
          const osc = audio.createOscillator();
          osc.type = "sine";
          osc.frequency.value = hz;
          const at = start + pulse * 0.045;
          osc.connect(envelope(audio, out, at, 0.12, 0.004, 0.03));
          osc.start(at);
          osc.stop(at + 0.05);
        }
      }
    }
  },
  gong(audio, out, t) {
    const base = 82;
    const partials: Array<[number, number, number]> = [
      [1, 0.5, 5.5], [1.42, 0.32, 4.5], [2.0, 0.28, 4.0], [2.37, 0.2, 3.4], [2.83, 0.16, 3.0], [3.54, 0.12, 2.4], [4.2, 0.08, 1.8],
    ];
    for (const [ratio, peak, decay] of partials) {
      const osc = audio.createOscillator();
      osc.type = "sine";
      osc.frequency.value = base * ratio;
      osc.detune.value = (Math.random() - 0.5) * 8;
      osc.connect(envelope(audio, out, t, peak, 0.01, decay));
      osc.start(t);
      osc.stop(t + decay + 0.1);
    }
    noiseHit(audio, out, t, "lowpass", 1200, 0.45, 0.3, 0.7); // mallet strike
  },
  blip(audio, out, t) {
    tone(audio, out, t, "square", 880, 1320, 0.05, 0.05);
  },
  select(audio, out, t) {
    tone(audio, out, t, "square", 660, 660, 0.07, 0.06);
    tone(audio, out, t + 0.06, "square", 990, 990, 0.07, 0.09);
  },
  coin(audio, out, t) {
    tone(audio, out, t, "square", 988, 988, 0.08, 0.07);
    tone(audio, out, t + 0.07, "square", 1319, 1319, 0.08, 0.32);
  },
};

/** Plays one cue; returns false when audio is locked (no user gesture yet) or muted. */
export function playSfx(cue: SfxCue | UiCue): boolean {
  if (!ctx || !master || ctx.state !== "running" || muted) return false;
  SYNTHS[cue](ctx, master, ctx.currentTime + 0.02);
  return true;
}
