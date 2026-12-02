/**
 * Optional live transcript via the browser Web Speech API (SpeechRecognition / webkitSpeechRecognition).
 * Bee Frontier stays the primary transcript; this is a fallback when no Bee is on stage.
 * Note: in Chrome, speech recognition is performed by the browser vendor's online speech service.
 * Silk on Fire TV has no SpeechRecognition, so the show falls back to Bee, typed text or samples.
 */

interface RecognitionAlternative {
  transcript: string;
}
interface RecognitionResult {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: RecognitionAlternative;
}
interface RecognitionEvent {
  readonly resultIndex: number;
  readonly results: { readonly length: number; [index: number]: RecognitionResult };
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isSpeechSupported(): boolean {
  return recognitionCtor() !== null;
}

export interface SpeechCapture {
  stop(): void;
}

/** Starts continuous English recognition; onText receives the running transcript (final + interim). */
export function startSpeechCapture(onText: (text: string) => void): SpeechCapture | null {
  const Ctor = recognitionCtor();
  if (!Ctor) return null;
  let recognition: Recognition;
  try {
    recognition = new Ctor();
  } catch {
    return null;
  }
  let finalText = "";
  let stopped = false;
  let failures = 0;
  let restart: ReturnType<typeof setTimeout> | undefined;
  recognition.lang = "en-US";
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.onresult = (event) => {
    if (stopped) return; // Chrome can deliver one last result after stop(): the joke is already locked in
    failures = 0;
    let interim = "";
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const result = event.results[i];
      const text = result?.[0]?.transcript ?? "";
      if (result?.isFinal) finalText = `${finalText} ${text}`.trim();
      else interim += text;
    }
    const combined = `${finalText} ${interim}`.replace(/\s+/g, " ").trim();
    if (combined) onText(combined.slice(0, 1000));
  };
  // no-speech / network / not-allowed: the show falls back silently (Bee, typed text or samples)
  recognition.onerror = () => {
    failures += 1;
  };
  recognition.onend = () => {
    // Chrome ends after a pause: keep listening until STOP, but give up after 3 errors in a row.
    if (stopped || failures >= 3) return;
    restart = setTimeout(() => {
      try {
        if (!stopped) recognition.start();
      } catch {
        // already started or blocked
      }
    }, 300);
  };
  try {
    recognition.start();
  } catch {
    return null;
  }
  return {
    stop() {
      stopped = true;
      clearTimeout(restart);
      try {
        recognition.stop();
      } catch {
        // ignore
      }
    },
  };
}
