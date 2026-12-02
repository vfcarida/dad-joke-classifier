/**
 * Real-time Web Audio room-acoustic analyzer.
 *
 * One MicSession (getUserMedia -> AudioContext -> AnalyserNode, fftSize 2048) feeds both the live
 * 32-bar equalizer and the 4-second post-punchline capture, so the room is asked for the mic once.
 * capture() samples every 50 ms and returns the contract AcousticTelemetry (dB = RMS dBFS + 100, 0-100):
 *   laugh_burst_count        300-3000 Hz onsets > 6 dB above the running mean, >= 150 ms apart
 *   groan_energy             80-300 Hz power share in voiced frames x voiced coverage x sustain
 *   awkward_silence_seconds  time below 50 on the 0-100 scale, capped at 4
 *   waveform_samples         exactly 24 peak levels across the window, 0-1 (contract)
 *   crowd_vibe               x-scoring-rules.crowd_vibe_rules (the backend recomputes it)
 * Only these numbers leave the browser; no audio is recorded or uploaded.
 *
 * The 4 preset generators return the seed-data presets, so a muted mic never stalls the show.
 */
import { SCORING_RULES, SEED, type AcousticTelemetry, type CrowdVibe } from "./contracts";

export const CAPTURE_SECONDS = 4;
export const WAVEFORM_SAMPLES = 24;
export const LIVE_BARS = 32;
const FRAME_MS = 50;
const SILENCE_LEVEL = 50;
const BURST_GAP_MS = 150;
const BURST_RISE_DB = 6;

export interface CaptureFrame {
  elapsed_ms: number;
  /** 0-100 (dBFS + 100) */
  level: number;
  peak_db: number;
  silence_seconds: number;
  bursts: number;
}

export class MicUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MicUnavailableError";
  }
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const round = (x: number, digits: number) => Math.round(x * 10 ** digits) / 10 ** digits;

export function deriveCrowdVibe(t: Pick<AcousticTelemetry, "groan_energy" | "laugh_burst_count" | "awkward_silence_seconds">): CrowdVibe {
  for (const rule of SCORING_RULES.crowd_vibe_rules) {
    if (rule.operator === "otherwise" || rule.feature === null || rule.value === null) return rule.crowd_vibe;
    if (t[rule.feature] >= rule.value) return rule.crowd_vibe;
  }
  return "PITY_CHUCKLE";
}

// ---------------------------------------------------------------- stage-safe presets

function preset(vibe: CrowdVibe): AcousticTelemetry {
  return structuredClone(SEED.acoustic_presets[vibe].acoustic_telemetry);
}

export const preset_roaring_laugh = (): AcousticTelemetry => preset("ROARING_LAUGH");
export const preset_collective_groan = (): AcousticTelemetry => preset("COLLECTIVE_DAD_GROAN");
export const preset_pity_chuckle = (): AcousticTelemetry => preset("PITY_CHUCKLE");
export const preset_crickets_silence = (): AcousticTelemetry => preset("DEAD_SILENCE_CRICKETS");

export const PRESET_GENERATORS: Record<CrowdVibe, () => AcousticTelemetry> = {
  ROARING_LAUGH: preset_roaring_laugh,
  COLLECTIVE_DAD_GROAN: preset_collective_groan,
  PITY_CHUCKLE: preset_pity_chuckle,
  DEAD_SILENCE_CRICKETS: preset_crickets_silence,
};

/** A preset re-labelled STAGE_FALLBACK: the live mic was unavailable when the timer ran out. */
export function stageFallbackTelemetry(vibe: CrowdVibe): AcousticTelemetry {
  return { ...preset(vibe), source_mode: "STAGE_FALLBACK" };
}

export function isMicSupported(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getUserMedia === "function";
}

/** Lively procedural equalizer for when there is no mic (deterministic in t, no Math.random). */
export function proceduralBars(t: number, count: number, energy: number, out: number[]): number[] {
  for (let i = 0; i < count; i += 1) {
    const x = i / count;
    const wave = 0.5 + 0.5 * Math.sin(t * 6.1 + x * 9.4) * Math.sin(t * 2.3 + x * 3.1 + 1.7);
    const shimmer = 0.5 + 0.5 * Math.sin(t * 13.7 + i * 2.39);
    out[i] = clamp(energy * (0.18 + 0.62 * wave + 0.2 * shimmer), 0.06, 1);
  }
  return out;
}

// ---------------------------------------------------------------- live session

function bandRange(lowHz: number, highHz: number, binHz: number, bins: number): [number, number] {
  return [Math.max(1, Math.floor(lowHz / binHz)), Math.min(bins - 1, Math.ceil(highHz / binHz))];
}

function bandPower(spectrumDb: Float32Array, [from, to]: [number, number]): number {
  let power = 0;
  for (let i = from; i <= to; i += 1) power += 10 ** ((spectrumDb[i] ?? -140) / 10);
  return power;
}

export interface CaptureOptions {
  seconds?: number;
  onFrame?: (frame: CaptureFrame) => void;
  signal?: AbortSignal;
}

export class MicSession {
  readonly #stream: MediaStream;
  readonly #ctx: AudioContext;
  readonly #source: MediaStreamAudioSourceNode;
  readonly #analyser: AnalyserNode;
  readonly #timeDomain: Float32Array<ArrayBuffer>;
  readonly #spectrum: Float32Array<ArrayBuffer>;
  readonly #binHz: number;
  #closed = false;

  private constructor(stream: MediaStream, ctx: AudioContext) {
    this.#stream = stream;
    this.#ctx = ctx;
    this.#source = ctx.createMediaStreamSource(stream);
    this.#analyser = ctx.createAnalyser();
    this.#analyser.fftSize = 2048;
    this.#analyser.smoothingTimeConstant = 0;
    this.#source.connect(this.#analyser);
    this.#timeDomain = new Float32Array(this.#analyser.fftSize);
    this.#spectrum = new Float32Array(this.#analyser.frequencyBinCount);
    this.#binHz = ctx.sampleRate / this.#analyser.fftSize;
  }

  /** Opens the room mic with voice processing off (it would erase laughs and groans). */
  static async open(): Promise<MicSession> {
    if (!isMicSupported()) throw new MicUnavailableError("No microphone API here (it needs HTTPS or localhost).");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (error) {
        const name = error instanceof Error ? error.name : "Error";
        throw new MicUnavailableError(name === "NotAllowedError" ? "Microphone permission was denied." : `Microphone unavailable (${name}).`);
      }
    }
    let ctx: AudioContext | null = null;
    try {
      ctx = new window.AudioContext();
      await ctx.resume().catch(() => undefined);
      return new MicSession(stream, ctx);
    } catch (error) {
      // Never leave the mic light on: release the stream if the audio graph cannot be built.
      stream.getTracks().forEach((track) => track.stop());
      void ctx?.close().catch(() => undefined);
      throw new MicUnavailableError(`Audio analyser unavailable (${error instanceof Error ? error.name : "Error"}).`);
    }
  }

  get closed(): boolean {
    return this.#closed;
  }

  /** Current 0-100 level (RMS dBFS + 100). */
  #level(): number {
    this.#analyser.getFloatTimeDomainData(this.#timeDomain);
    let sumSquares = 0;
    for (const sample of this.#timeDomain) sumSquares += sample * sample;
    const rms = Math.sqrt(sumSquares / this.#timeDomain.length);
    return clamp((rms > 0 ? 20 * Math.log10(rms) : -100) + 100, 0, 100);
  }

  /** Fills `out` with `count` log-spaced spectrum bars (80 Hz - 8 kHz), 0-1, for the live equalizer. */
  bars(count: number, out: number[]): number[] {
    if (this.#closed) return proceduralBars(0, count, 0.1, out);
    this.#analyser.getFloatFrequencyData(this.#spectrum);
    const lo = Math.log(80);
    const hi = Math.log(8000);
    for (let b = 0; b < count; b += 1) {
      const from = Math.max(1, Math.floor(Math.exp(lo + ((hi - lo) * b) / count) / this.#binHz));
      const to = Math.max(from, Math.floor(Math.exp(lo + ((hi - lo) * (b + 1)) / count) / this.#binHz));
      let peak = -140;
      for (let i = from; i <= to && i < this.#spectrum.length; i += 1) peak = Math.max(peak, this.#spectrum[i] ?? -140);
      out[b] = clamp((peak + 100) / 70, 0.04, 1);
    }
    return out;
  }

  /** Samples the room for `seconds` and returns AcousticTelemetry. */
  capture(options: CaptureOptions = {}): Promise<AcousticTelemetry> {
    const seconds = options.seconds ?? CAPTURE_SECONDS;
    const spectrum = this.#spectrum;
    const low = bandRange(80, 300, this.#binHz, spectrum.length);
    const mid = bandRange(300, 3000, this.#binHz, spectrum.length);
    const levels: number[] = [];
    let bursts = 0;
    let lastBurstAt = -Infinity;
    let midMeanDb: number | null = null;
    let voicedFrames = 0;
    let lowShareSum = 0;
    let peak = 0;
    let silentFrames = 0;

    return new Promise<AcousticTelemetry>((resolve, reject) => {
      const started = performance.now();
      const onAbort = () => {
        clearInterval(timer);
        reject(new DOMException("Capture cancelled", "AbortError"));
      };
      if (options.signal?.aborted) return onAbort();
      options.signal?.addEventListener("abort", onAbort, { once: true });

      const timer = setInterval(() => {
        if (this.#closed) return onAbort();
        const level = this.#level();
        this.#analyser.getFloatFrequencyData(spectrum);
        const lowPower = bandPower(spectrum, low);
        const midPower = bandPower(spectrum, mid);
        const midDb = 10 * Math.log10(midPower + 1e-12);
        const elapsed = performance.now() - started;

        if (midMeanDb !== null && level >= SILENCE_LEVEL && midDb > midMeanDb + BURST_RISE_DB && elapsed - lastBurstAt >= BURST_GAP_MS) {
          bursts += 1;
          lastBurstAt = elapsed;
        }
        midMeanDb = midMeanDb === null ? midDb : 0.9 * midMeanDb + 0.1 * midDb;
        if (level >= SILENCE_LEVEL) {
          voicedFrames += 1;
          lowShareSum += lowPower / (lowPower + midPower + 1e-12);
        } else {
          silentFrames += 1;
        }
        levels.push(level);
        peak = Math.max(peak, level);
        options.onFrame?.({
          elapsed_ms: elapsed,
          level: round(level, 1),
          peak_db: round(peak, 1),
          silence_seconds: round(Math.min(4, (silentFrames * FRAME_MS) / 1000), 1),
          bursts,
        });

        if (elapsed < seconds * 1000) return;
        clearInterval(timer);
        options.signal?.removeEventListener("abort", onAbort);

        const frames = Math.max(1, levels.length);
        const coverage = voicedFrames / frames;
        const lowShare = voicedFrames ? lowShareSum / voicedFrames : 0;
        const sustain = 1 - Math.min(1, bursts / 6);
        const chunk = levels.length / WAVEFORM_SAMPLES;
        const waveform = Array.from({ length: WAVEFORM_SAMPLES }, (_, i) => {
          const slice = levels.slice(Math.floor(i * chunk), Math.max(Math.floor(i * chunk) + 1, Math.floor((i + 1) * chunk)));
          return round(clamp(((slice.length ? Math.max(...slice) : 0) - 30) / 60, 0, 1), 3);
        });
        const features = {
          laugh_burst_count: Math.min(50, bursts),
          groan_energy: round(clamp(lowShare * coverage * sustain * 1.6, 0, 1), 3),
          awkward_silence_seconds: round(Math.min(4, (silentFrames * FRAME_MS) / 1000), 2),
        };
        resolve({
          source_mode: "LIVE_MICROPHONE",
          window_seconds: seconds,
          peak_db: round(peak, 1),
          avg_db: round(levels.reduce((a, b) => a + b, 0) / frames, 1),
          ...features,
          crowd_vibe: deriveCrowdVibe(features),
          waveform_samples: waveform,
        });
      }, FRAME_MS);
    });
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#stream.getTracks().forEach((track) => track.stop());
    this.#source.disconnect();
    void this.#ctx.close().catch(() => undefined);
  }
}
