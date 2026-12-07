import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import * as customerApi from "@/api/customerApi";
import { getAxiosErrorMessage } from "@/lib/getAxiosErrorMessage";

export type VoicePhase = "idle" | "listening" | "thinking" | "speaking" | "error";

export type VoiceSendResult = {
  assistantText: string;
  /** When true, pause the listen loop so the user can tap chat actions (quote / map). */
  pauseForUiAction?: boolean;
  /** When true, speak assistantText as the authoritative reply even if filler was already spoken. */
  replaceSpeech?: boolean;
  /** Shipper voice: do not speak the reply — stay quiet and keep listening. */
  silent?: boolean;
  /** If the user stays quiet after a wait, speak this gentle nudge once. */
  readyPrompt?: string;
  /** Longer end-of-utterance silence while the user looks something up (ms). */
  extendedSilenceMs?: number;
};

export type VoiceSendHooks = {
  /** Always true when the mic loop is driving the turn. */
  voiceMode?: boolean;
  /** Called as assistant tokens stream in — used to start speaking before the full reply finishes. */
  onAssistantPartial?: (textSoFar: string) => void;
};

type Options = {
  enabled: boolean;
  /** Sends transcript through the existing shipper advisor pipeline. */
  sendText: (text: string, hooks?: VoiceSendHooks) => Promise<VoiceSendResult | null>;
};

const SILENCE_MS = 1200;
const PATIENT_SILENCE_MS = 3500;
const MIN_SPEECH_MS = 500;
const MAX_RECORD_MS = 28_000;
const PATIENT_MAX_RECORD_MS = 45_000;
const READY_PROMPT_DELAY_MS = 8000;
const SPEECH_LEVEL = 0.015;
/** Keep spoken replies long enough for one full wizard question + short ack. */
const MAX_SPOKEN_CHARS = 520;

type ListenOptions = {
  silenceMs: number;
  maxRecordMs: number;
  readyPrompt?: string;
};

type BrowserSpeechRecognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: {
    resultIndex: number;
    results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
  }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

function getSpeechRecognitionCtor(): (new () => BrowserSpeechRecognition) | null {
  if (typeof window === "undefined") return null;
  const w = window as Window & {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
  return candidates.find((t) => MediaRecorder.isTypeSupported(t));
}

function voiceErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  return getAxiosErrorMessage(error, fallback);
}

/** First 1–2 sentences (or a short clip) for speech — long FAQ answers must not block the mic loop. */
export function toSpokenReply(text: string, maxChars = MAX_SPOKEN_CHARS): string {
  const cleaned = text
    .replace(/\*\*/g, "")
    .replace(/`/g, "")
    .replace(/^\s*[-*•]\s+/gm, "")
    .replace(/\n+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  if (cleaned.length <= maxChars) return cleaned;

  const sentences = cleaned.match(/[^.!?]+[.!?]+/g);
  if (sentences?.length) {
    let out = "";
    for (const s of sentences) {
      const next = `${out}${s}`;
      if (next.length > maxChars) break;
      out = next;
      if (out.length >= 140) break;
    }
    if (out.trim()) {
      const more = cleaned.length > out.length;
      return more ? `${out.trim()} I put the full details in the chat.` : out.trim();
    }
  }
  return `${cleaned.slice(0, maxChars).replace(/\s+\S*$/, "")}. I put the full details in the chat.`;
}

function pickBrowserFemaleVoice(): SpeechSynthesisVoice | null {
  if (typeof window === "undefined" || !window.speechSynthesis) return null;
  const voices = window.speechSynthesis.getVoices();
  const preferred = voices.find(
    (v) =>
      /female|woman|zira|samantha|jenny|aria|susan|victoria|google uk english female/i.test(
        `${v.name} ${v.voiceURI}`
      )
  );
  return preferred ?? voices.find((v) => v.lang.startsWith("en")) ?? null;
}

function speakWithBrowserTts(text: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !window.speechSynthesis) {
      reject(new Error("Speech playback is not available in this browser."));
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "en-US";
    utter.rate = 0.98;
    utter.pitch = 1.02;
    const voice = pickBrowserFemaleVoice();
    if (voice) utter.voice = voice;
    utter.onend = () => resolve();
    utter.onerror = () => reject(new Error("Browser speech playback failed."));
    window.speechSynthesis.speak(utter);
  });
}

function looksLikeAddressSpeech(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  if (/^\d+[A-Za-z]?\b/.test(t)) return true;
  if (
    /\d/.test(t) &&
    /\b(street|st|avenue|ave|road|rd|drive|dr|boulevard|blvd|lane|ln|way|court|ct|ontario|\bon\b|canada)\b/i.test(
      t
    )
  ) {
    return true;
  }
  if (/\b(ontario|on|canada|british columbia|alberta|quebec)\b/i.test(t) && t.length >= 10) return true;
  if (
    /\b(centre|center|mall|plaza|square|park|station|airport|building|complex|market)\b/i.test(t) &&
    t.length >= 8
  ) {
    return true;
  }
  return false;
}

export function useVoiceConversation(options: Options) {
  const { enabled, sendText } = options;
  const [active, setActive] = useState(false);
  const [phase, setPhase] = useState<VoicePhase>("idle");
  const [statusText, setStatusText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);

  const activeRef = useRef(false);
  const phaseRef = useRef<VoicePhase>("idle");
  const cancelledRef = useRef(false);
  const sendTextRef = useRef(sendText);
  sendTextRef.current = sendText;
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const recordStartedAtRef = useRef(0);
  const heardSpeechRef = useRef(false);
  const maxTimerRef = useRef<number | null>(null);
  const readyTimerRef = useRef<number | null>(null);
  const readyPromptSpokenRef = useRef(false);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const loopGenerationRef = useRef(0);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const browserFinalRef = useRef("");
  const browserInterimRef = useRef("");
  const listenOptsRef = useRef<ListenOptions>({
    silenceMs: SILENCE_MS,
    maxRecordMs: MAX_RECORD_MS,
  });

  const setPhaseSafe = (p: VoicePhase) => {
    phaseRef.current = p;
    setPhase(p);
  };

  const stopBrowserRecognition = () => {
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (!rec) return;
    rec.onresult = null;
    rec.onerror = null;
    rec.onend = null;
    try {
      rec.stop();
    } catch {
      try {
        rec.abort();
      } catch {
        /* ignore */
      }
    }
  };

  const clearSilenceTimer = () => {
    if (silenceTimerRef.current != null) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  };

  const clearMaxTimer = () => {
    if (maxTimerRef.current != null) {
      window.clearTimeout(maxTimerRef.current);
      maxTimerRef.current = null;
    }
  };

  const clearReadyTimer = () => {
    if (readyTimerRef.current != null) {
      window.clearTimeout(readyTimerRef.current);
      readyTimerRef.current = null;
    }
  };

  const stopMeter = () => {
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setLevel(0);
  };

  const stopPlayback = useCallback(() => {
    const el = audioElRef.current;
    if (el) {
      el.pause();
      el.src = "";
      audioElRef.current = null;
    }
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  }, []);

  /** Stop recorder/meter only — keep the mic stream for the next listen turn. */
  const stopRecorderOnly = useCallback(() => {
    clearSilenceTimer();
    clearMaxTimer();
    clearReadyTimer();
    stopMeter();
    stopBrowserRecognition();
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") {
      try {
        rec.stop();
      } catch {
        /* ignore */
      }
    }
    recorderRef.current = null;
  }, []);

  const teardownMic = useCallback(() => {
    stopRecorderOnly();
    stopBrowserRecognition();
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
    void audioCtxRef.current?.close().catch(() => undefined);
    audioCtxRef.current = null;
    analyserRef.current = null;
  }, [stopRecorderOnly]);

  const ensureMicStream = useCallback(async (): Promise<MediaStream> => {
    const existing = mediaStreamRef.current;
    if (existing && existing.getAudioTracks().some((t) => t.readyState === "live")) {
      return existing;
    }
    existing?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
    void audioCtxRef.current?.close().catch(() => undefined);
    audioCtxRef.current = null;
    analyserRef.current = null;

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    mediaStreamRef.current = stream;
    return stream;
  }, []);

  const exitVoice = useCallback(() => {
    cancelledRef.current = true;
    activeRef.current = false;
    loopGenerationRef.current += 1;
    stopPlayback();
    stopBrowserRecognition();
    teardownMic();
    listenOptsRef.current = { silenceMs: SILENCE_MS, maxRecordMs: MAX_RECORD_MS };
    setActive(false);
    setPhaseSafe("idle");
    setStatusText("");
    setError(null);
  }, [stopPlayback, teardownMic]);

  const playAssistantSpeech = useCallback(
    async (text: string, generation: number): Promise<void> => {
      const spoken = toSpokenReply(text);
      if (!spoken || cancelledRef.current || generation !== loopGenerationRef.current) return;

      setPhaseSafe("speaking");
      setStatusText("Speaking…");

      try {
        const url = await customerApi.synthesizeShipperSpeech(spoken);
        if (cancelledRef.current || generation !== loopGenerationRef.current) {
          URL.revokeObjectURL(url);
          return;
        }
        objectUrlRef.current = url;
        await new Promise<void>((resolve, reject) => {
          const audio = new Audio(url);
          audioElRef.current = audio;
          audio.onended = () => resolve();
          audio.onerror = () => reject(new Error("Could not play assistant audio."));
          void audio.play().catch(reject);
        });
        return;
      } catch (primaryErr) {
        if (cancelledRef.current || generation !== loopGenerationRef.current) return;
        console.warn("[voice] OpenAI TTS failed, using browser speech:", primaryErr);
      }

      if (typeof window !== "undefined" && window.speechSynthesis) {
        await speakWithBrowserTts(spoken);
        return;
      }
      throw new Error("Could not speak the reply.");
    },
    []
  );

  const scheduleReadyPrompt = useCallback(
    (generation: number, prompt: string) => {
      clearReadyTimer();
      readyPromptSpokenRef.current = false;
      readyTimerRef.current = window.setTimeout(() => {
        void (async () => {
          if (cancelledRef.current || generation !== loopGenerationRef.current || !activeRef.current) return;
          if (phaseRef.current !== "listening") return;
          if (readyPromptSpokenRef.current) return;
          readyPromptSpokenRef.current = true;
          await playAssistantSpeech(prompt, generation);
          if (cancelledRef.current || generation !== loopGenerationRef.current || !activeRef.current) return;
          setPhaseSafe("listening");
          setStatusText("");
        })();
      }, READY_PROMPT_DELAY_MS);
    },
    [playAssistantSpeech]
  );

  const beginListeningRef = useRef<(generation: number, opts?: Partial<ListenOptions>) => Promise<void>>(
    async () => undefined
  );

  const beginListening = useCallback(
    async (generation: number, opts?: Partial<ListenOptions>) => {
      if (cancelledRef.current || generation !== loopGenerationRef.current || !activeRef.current) return;

      if (opts) {
        listenOptsRef.current = {
          silenceMs: opts.silenceMs ?? listenOptsRef.current.silenceMs,
          maxRecordMs: opts.maxRecordMs ?? listenOptsRef.current.maxRecordMs,
          readyPrompt: opts.readyPrompt ?? listenOptsRef.current.readyPrompt,
        };
      } else {
        listenOptsRef.current = {
          silenceMs: SILENCE_MS,
          maxRecordMs: MAX_RECORD_MS,
        };
      }

      const { silenceMs, maxRecordMs, readyPrompt } = listenOptsRef.current;

      stopRecorderOnly();
      chunksRef.current = [];
      heardSpeechRef.current = false;
      browserFinalRef.current = "";
      browserInterimRef.current = "";
      setError(null);
      setPhaseSafe("listening");
      setStatusText("");

      if (readyPrompt) {
        scheduleReadyPrompt(generation, readyPrompt);
      }

      let stream: MediaStream;
      try {
        stream = await ensureMicStream();
      } catch {
        setPhaseSafe("error");
        setError("Microphone permission is required for voice mode.");
        setStatusText("Microphone blocked");
        return;
      }
      if (cancelledRef.current || generation !== loopGenerationRef.current) return;

      const SpeechRecognitionCtor = getSpeechRecognitionCtor();
      if (SpeechRecognitionCtor) {
        try {
          const recognition = new SpeechRecognitionCtor();
          recognition.continuous = true;
          recognition.interimResults = true;
          recognition.lang = "en-US";
          recognition.onresult = (event) => {
            let finalText = "";
            let interimText = "";
            for (let i = 0; i < event.results.length; i++) {
              const row = event.results[i];
              if (!row) continue;
              if (row.isFinal) finalText += row[0]?.transcript ?? "";
              else interimText += row[0]?.transcript ?? "";
            }
            browserFinalRef.current = finalText.replace(/\s+/g, " ").trim();
            browserInterimRef.current = interimText.replace(/\s+/g, " ").trim();
            const combined = `${browserFinalRef.current} ${browserInterimRef.current}`.trim();
            if (combined) {
              heardSpeechRef.current = true;
              clearReadyTimer();
              readyPromptSpokenRef.current = false;
            }
          };
          recognition.onerror = () => {
            /* Whisper fallback still available */
          };
          recognition.onend = () => {
            /* silence/stop will restart listening via recorder path */
          };
          recognitionRef.current = recognition;
          recognition.start();
        } catch {
          recognitionRef.current = null;
        }
      }

      const mimeType = pickMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      const finishRecording = () => {
        if (recorder.state === "inactive") return;
        clearSilenceTimer();
        clearMaxTimer();
        stopMeter();
        stopBrowserRecognition();
        try {
          recorder.requestData?.();
        } catch {
          /* ignore */
        }
        try {
          recorder.stop();
        } catch {
          /* ignore */
        }
      };

      recorder.onstop = () => {
        void (async () => {
          if (cancelledRef.current || generation !== loopGenerationRef.current || !activeRef.current) return;

          await new Promise((r) => window.setTimeout(r, 220));
          if (cancelledRef.current || generation !== loopGenerationRef.current || !activeRef.current) return;

          const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
          chunksRef.current = [];
          const finalText = browserFinalRef.current.trim();
          const interimText = browserInterimRef.current.trim();
          browserFinalRef.current = "";
          browserInterimRef.current = "";
          const browserText = finalText || interimText;

          if (!heardSpeechRef.current && !browserText) {
            await beginListeningRef.current(generation, listenOptsRef.current);
            return;
          }

          try {
            setPhaseSafe("thinking");
            setStatusText("Understanding…");

            let text = "";
            const addressHint = looksLikeAddressSpeech(browserText);
            if (blob.size >= 200) {
              try {
                text = (
                  await customerApi.transcribeShipperVoice(blob, {
                    addressHint: true,
                  })
                ).text.trim();
              } catch (whisperErr) {
                console.warn("[voice] Whisper STT failed, using browser text:", whisperErr);
              }
            }
            if (!text) {
              text = browserText;
            } else if (browserText && addressHint && text.toLowerCase() !== browserText.toLowerCase()) {
              // For addresses, Whisper is authoritative over browser STT (fewer street-name errors).
              console.info("[voice] Using Whisper transcript for address turn.");
            }
            if (!text && blob.size < 200) {
              await beginListeningRef.current(generation, listenOptsRef.current);
              return;
            }
            if (!text.trim()) {
              throw new Error("I could not hear a clear address or question. Please try speaking again.");
            }
            if (cancelledRef.current || generation !== loopGenerationRef.current) return;

            clearReadyTimer();
            setStatusText("Thinking…");
            const result = await sendTextRef.current(text, {
              voiceMode: true,
            });
            if (cancelledRef.current || generation !== loopGenerationRef.current) return;

            const reply = result?.assistantText?.trim() ?? "";
            const silent = Boolean(result?.silent);
            const nextListen: Partial<ListenOptions> = {
              silenceMs: result?.extendedSilenceMs ?? PATIENT_SILENCE_MS,
              maxRecordMs: PATIENT_MAX_RECORD_MS,
              readyPrompt: result?.readyPrompt,
            };

            if (silent) {
              await beginListeningRef.current(generation, nextListen);
              return;
            }

            if (reply) {
              if (result?.replaceSpeech) stopPlayback();
              await playAssistantSpeech(reply, generation);
            }
            if (cancelledRef.current || generation !== loopGenerationRef.current) return;

            if (result?.pauseForUiAction) {
              setStatusText("Continue in chat — tap a button when ready");
              setPhaseSafe("idle");
              activeRef.current = false;
              setActive(false);
              teardownMic();
              toast.message("Voice paused — use the button in chat to continue your quote.");
              return;
            }

            listenOptsRef.current = {
              silenceMs: result?.extendedSilenceMs ?? SILENCE_MS,
              maxRecordMs: MAX_RECORD_MS,
              readyPrompt: result?.readyPrompt,
            };
            await beginListeningRef.current(generation, listenOptsRef.current);
          } catch (e) {
            if (cancelledRef.current || generation !== loopGenerationRef.current) return;
            const msg = voiceErrorMessage(e, "Voice turn failed. Try again or exit voice mode.");
            stopRecorderOnly();
            setError(msg);
            setPhaseSafe("error");
            setStatusText("Something went wrong");
          }
        })();
      };

      if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
        const ctx = new AudioContext();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 2048;
        source.connect(analyser);
        analyserRef.current = analyser;
      } else if (audioCtxRef.current.state === "suspended") {
        void audioCtxRef.current.resume().catch(() => undefined);
      }

      const analyser = analyserRef.current;
      if (!analyser) {
        setPhaseSafe("error");
        setError("Could not start the microphone meter.");
        setStatusText("Something went wrong");
        return;
      }

      const data = new Uint8Array(analyser.fftSize);
      recordStartedAtRef.current = Date.now();

      const tick = () => {
        if (!analyserRef.current || cancelledRef.current) return;
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i]! - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / data.length);
        setLevel(Math.min(1, rms * 4));

        const elapsed = Date.now() - recordStartedAtRef.current;
        if (rms > SPEECH_LEVEL) {
          heardSpeechRef.current = true;
          clearSilenceTimer();
          if (elapsed >= MIN_SPEECH_MS) {
            silenceTimerRef.current = window.setTimeout(() => {
              if (heardSpeechRef.current) finishRecording();
            }, silenceMs);
          }
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);

      recorder.start(200);
      maxTimerRef.current = window.setTimeout(() => {
        if (recorder.state === "recording") finishRecording();
      }, maxRecordMs);
    },
    [ensureMicStream, playAssistantSpeech, scheduleReadyPrompt, stopPlayback, stopRecorderOnly, teardownMic]
  );
  beginListeningRef.current = beginListening;

  const startVoice = useCallback(async () => {
    if (!enabled) return;
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError("Voice mode is not supported in this browser.");
      setPhaseSafe("error");
      return;
    }
    cancelledRef.current = false;
    stopPlayback();
    loopGenerationRef.current += 1;
    const generation = loopGenerationRef.current;
    activeRef.current = true;
    setActive(true);
    setError(null);
    listenOptsRef.current = { silenceMs: SILENCE_MS, maxRecordMs: MAX_RECORD_MS };
    await beginListening(generation);
  }, [beginListening, enabled, stopPlayback]);

  const retryListening = useCallback(() => {
    if (!enabled || !activeRef.current) {
      void startVoice();
      return;
    }
    setError(null);
    const generation = loopGenerationRef.current;
    void beginListeningRef.current(generation, listenOptsRef.current);
  }, [enabled, startVoice]);

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      activeRef.current = false;
      stopPlayback();
      teardownMic();
    };
  }, [stopPlayback, teardownMic]);

  return {
    active,
    phase,
    statusText,
    error,
    level,
    startVoice,
    exitVoice,
    retryListening,
  };
}
