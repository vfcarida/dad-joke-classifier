/**
 * Real-time Web Audio room-acoustic feature extractor (4 s post-punchline window).
 *
 * getUserMedia -> AudioContext -> AnalyserNode (fftSize 2048), sampled every 50 ms. Produces the
 * contract AcousticTelemetry in the browser: dB values are RMS dBFS + 100 on a 0-100 scale.
 *   laugh_burst_count        300-3000 Hz onsets > 6 dB above the running mean, >= 150 ms apart
 *   groan_energy             80-300 Hz power share in voiced frames x voiced coverage x sustain
 *                            (sustain = fewer laugh bursts), so a long low "uuugh" scores high
 *   awkward_silence_seconds  time below 50 on the 0-100 scale, capped at 4
 *   waveform_samples         24 peak levels across the window, 0-1
 *   crowd_vibe               x-scoring-rules.crowd_vibe_rules (the backend recomputes it)
 *
 * The 4 preset generators return the seed-data presets, so a muted mic never stalls the demo.
 */
import { SCORING_RULES, SEED, type AcousticTelemetry, type CrowdVibe } from "./contracts";

export const CAPTURE_SECONDS = 4;
export const WAVEFORM_BARS = 24;
const FRAME_MS = 50;
const SILENCE_LEVEL = 50;
const BURST_GAP_MS = 150;
const BURST_RISE_DB = 6;

export interface LiveFrame {
  elapsed_ms: number;
  /** 0-100 (dBFS + 100) */
  level: number;
  /** 24 live spectrum bars, 0-1 */
  bars: number[];
}

export class MicUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MicUnavailableError";
  }
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const round = (x: number, digits: number) => Math.round(x * 10 ** digits) / 10 ** digits;

export function deriveCrowdVibe(
  t: Pick<AcousticTelemetry, "groan_energy" | "laugh_burst_count" | "awkward_silence_seconds">,
): CrowdVibe {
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

/** The selected preset, re-labelled STAGE_FALLBACK because the live mic failed. */
export function stageFallbackTelemetry(vibe: CrowdVibe): AcousticTelemetry {
  return { ...preset(vibe), source_mode: "STAGE_FALLBACK" };
}

export function isMicSupported(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getUserMedia === "function";
}

// ---------------------------------------------------------------- live capture

async function openMicrophone(): Promise<MediaStream> {
  if (!isMicSupported()) throw new MicUnavailableError("No microphone API here (it needs HTTPS or localhost).");
  try {
    // Raw room sound: browser voice processing would erase laughs and groans.
    return await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  } catch {
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      const name = error instanceof Error ? error.name : "Error";
      throw new MicUnavailableError(name === "NotAllowedError" ? "Microphone permission was denied." : `Microphone unavailable (${name}).`);
    }
  }
}

function bandRange(lowHz: number, highHz: number, binHz: number, bins: number): [number, number] {
  return [Math.max(1, Math.floor(lowHz / binHz)), Math.min(bins - 1, Math.ceil(highHz / binHz))];
}

function bandPower(spectrumDb: Float32Array, [from, to]: [number, number]): number {
  let power = 0;
  for (let i = from; i <= to; i += 1) power += 10 ** ((spectrumDb[i] ?? -140) / 10);
  return power;
}

/** 24 log-spaced spectrum bars (80 Hz - 8 kHz) for the live meter. */
function spectrumBars(spectrumDb: Float32Array, binHz: number): number[] {
  const bars: number[] = [];
  const lo = Math.log(80);
  const hi = Math.log(8000);
  for (let b = 0; b < WAVEFORM_BARS; b += 1) {
    const from = Math.max(1, Math.floor(Math.exp(lo + ((hi - lo) * b) / WAVEFORM_BARS) / binHz));
    const to = Math.max(from, Math.floor(Math.exp(lo + ((hi - lo) * (b + 1)) / WAVEFORM_BARS) / binHz));
    let peak = -140;
    for (let i = from; i <= to && i < spectrumDb.length; i += 1) peak = Math.max(peak, spectrumDb[i] ?? -140);
    bars.push(round(clamp((peak + 100) / 70, 0, 1), 3));
  }
  return bars;
}

export interface CaptureOptions {
  seconds?: number;
  onFrame?: (frame: LiveFrame) => void;
  signal?: AbortSignal;
}

/** Records the room for `seconds` and returns AcousticTelemetry. Throws MicUnavailableError. */
export async function captureRoomReaction(options: CaptureOptions = {}): Promise<AcousticTelemetry> {
  const seconds = options.seconds ?? CAPTURE_SECONDS;
  const stream = await openMicrophone();
  const AudioCtor = window.AudioContext;
  const ctx = new AudioCtor();
  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = 0;
  source.connect(analyser);
  await ctx.resume().catch(() => undefined);

  const timeDomain = new Float32Array(analyser.fftSize);
  const spectrum = new Float32Array(analyser.frequencyBinCount);
  const binHz = ctx.sampleRate / analyser.fftSize;
  const low = bandRange(80, 300, binHz, spectrum.length);
  const mid = bandRange(300, 3000, binHz, spectrum.length);

  const levels: number[] = [];
  let bursts = 0;
  let lastBurstAt = -Infinity;
  let midMeanDb: number | null = null;
  let voicedFrames = 0;
  let lowShareSum = 0;

  const cleanup = () => {
    stream.getTracks().forEach((track) => track.stop());
    source.disconnect();
    void ctx.close().catch(() => undefined);
  };

  return new Promise<AcousticTelemetry>((resolve, reject) => {
    const started = performance.now();
    const onAbort = () => {
      clearInterval(timer);
      cleanup();
      reject(new DOMException("Capture cancelled", "AbortError"));
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });

    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(timeDomain);
      analyser.getFloatFrequencyData(spectrum);
      let sumSquares = 0;
      for (const sample of timeDomain) sumSquares += sample * sample;
      const rms = Math.sqrt(sumSquares / timeDomain.length);
      const level = clamp((rms > 0 ? 20 * Math.log10(rms) : -100) + 100, 0, 100);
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
      }
      levels.push(level);
      options.onFrame?.({ elapsed_ms: elapsed, level: round(level, 1), bars: spectrumBars(spectrum, binHz) });

      if (elapsed < seconds * 1000) return;
      clearInterval(timer);
      options.signal?.removeEventListener("abort", onAbort);
      cleanup();

      const frames = Math.max(1, levels.length);
      const coverage = voicedFrames / frames;
      const lowShare = voicedFrames ? lowShareSum / voicedFrames : 0;
      const sustain = 1 - Math.min(1, bursts / 6);
      const chunk = levels.length / WAVEFORM_BARS;
      const waveform = Array.from({ length: WAVEFORM_BARS }, (_, i) => {
        const slice = levels.slice(Math.floor(i * chunk), Math.max(Math.floor(i * chunk) + 1, Math.floor((i + 1) * chunk)));
        return round(clamp(((slice.length ? Math.max(...slice) : 0) - 30) / 60, 0, 1), 3);
      });
      const features = {
        laugh_burst_count: Math.min(50, bursts),
        groan_energy: round(clamp(lowShare * coverage * sustain * 1.6, 0, 1), 3),
        awkward_silence_seconds: round(Math.min(4, (levels.filter((l) => l < SILENCE_LEVEL).length * FRAME_MS) / 1000), 2),
      };
      resolve({
        source_mode: "LIVE_MICROPHONE",
        window_seconds: seconds,
        peak_db: round(Math.max(...levels, 0), 1),
        avg_db: round(levels.reduce((a, b) => a + b, 0) / frames, 1),
        ...features,
        crowd_vibe: deriveCrowdVibe(features),
        waveform_samples: waveform,
      });
    }, FRAME_MS);
  });
}
