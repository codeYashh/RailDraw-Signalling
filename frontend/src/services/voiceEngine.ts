export type VoiceStatus = 'idle' | 'listening' | 'paused' | 'error';

export type VoiceLang = 'en-IN' | 'hi-IN';

export interface VoiceState {
  status: VoiceStatus;
  lang: VoiceLang;
  /** Committed final transcript accumulated across pauses & restarts */
  buffer: string;
  /** Live partial result from the current active utterance */
  interim: string;
  /** Seconds remaining before inactivity auto-stop (only warning when <= 10) */
  inactivitySecondsLeft: number | null;
  error: string | null;
}

export interface RecognizerLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: any) => void) | null;
  onerror: ((event: any) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

export interface VoiceControllerOptions {
  createRecognizer: () => RecognizerLike | null;
  onStateChange: (state: VoiceState) => void;
  restartDelayMs?: number;
  inactivityLimitMs?: number;
  inactivityWarningMs?: number;
  initialLang?: VoiceLang;
  initialBuffer?: string;
}

const DEFAULT_RESTART_DELAY_MS = 260;
const DEFAULT_INACTIVITY_LIMIT_MS = 60_000;
const DEFAULT_INACTIVITY_WARNING_MS = 10_000;

/**
 * Resilient continuous-listening voice controller that survives Google/Android
 * SpeechRecognizer silence cutoffs, ERROR_NO_MATCH, speech timeouts, and ERROR_RECOGNIZER_BUSY.
 *
 * - Keeps an immutable transcript buffer across automatic restarts.
 * - Creates a fresh recognizer instance on every restart with a short delay.
 * - Shows live partial results after the committed buffer.
 * - Stops ONLY on explicit Stop, backgrounding, fatal error, or 60s inactivity limit.
 * - Never auto-submits the transcript.
 */
export class ContinuousVoiceController {
  private createRecognizer: () => RecognizerLike | null;
  private onStateChange: (state: VoiceState) => void;
  private restartDelayMs: number;
  private inactivityLimitMs: number;
  private inactivityWarningMs: number;

  private activeRecog: RecognizerLike | null = null;
  private shouldKeepListening = false;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private inactivityTimer: ReturnType<typeof setTimeout> | null = null;
  private countdownInterval: ReturnType<typeof setInterval> | null = null;
  private lastActivityMs = 0;

  private state: VoiceState;

  constructor(options: VoiceControllerOptions) {
    this.createRecognizer = options.createRecognizer;
    this.onStateChange = options.onStateChange;
    this.restartDelayMs = options.restartDelayMs ?? DEFAULT_RESTART_DELAY_MS;
    this.inactivityLimitMs = options.inactivityLimitMs ?? DEFAULT_INACTIVITY_LIMIT_MS;
    this.inactivityWarningMs = options.inactivityWarningMs ?? DEFAULT_INACTIVITY_WARNING_MS;

    this.state = {
      status: 'idle',
      lang: options.initialLang ?? 'en-IN',
      buffer: (options.initialBuffer ?? '').trim(),
      interim: '',
      inactivitySecondsLeft: null,
      error: null,
    };
  }

  getState(): VoiceState {
    return { ...this.state };
  }

  getFullTranscript(): string {
    return [this.state.buffer.trim(), this.state.interim.trim()].filter(Boolean).join(' ');
  }

  setBuffer(text: string): void {
    this.state.buffer = text;
    if (this.state.status !== 'listening') {
      this.state.interim = '';
    }
    this.emit();
  }

  setLang(lang: VoiceLang): void {
    this.state.lang = lang;
    this.emit();
    if (this.state.status === 'listening') {
      // Restart cleanly with new language while preserving buffer
      this.destroyRecognizer();
      this.scheduleRestart();
    }
  }

  clear(): void {
    this.state.buffer = '';
    this.state.interim = '';
    this.state.error = null;
    this.emit();
  }

  start(): boolean {
    if (this.state.status === 'listening') return true;
    this.shouldKeepListening = true;
    this.state.error = null;
    this.state.interim = '';
    this.resetInactivityTimer();
    const ok = this.spawnRecognizer();
    if (!ok) {
      this.shouldKeepListening = false;
      this.clearTimers();
      this.state.status = 'error';
      this.state.error = 'Voice recognition is unavailable on this device. You can type your route details.';
      this.emit();
      return false;
    }
    this.state.status = 'listening';
    this.emit();
    return true;
  }

  pause(): void {
    if (this.state.status !== 'listening') return;
    this.commitInterimToBuffer();
    this.shouldKeepListening = false;
    this.clearTimers();
    this.destroyRecognizer();
    this.state.status = 'paused';
    this.state.inactivitySecondsLeft = null;
    this.emit();
  }

  resume(): boolean {
    if (this.state.status === 'listening') return true;
    return this.start();
  }

  stop(): void {
    this.commitInterimToBuffer();
    this.shouldKeepListening = false;
    this.clearTimers();
    this.destroyRecognizer();
    this.state.status = 'idle';
    this.state.interim = '';
    this.state.inactivitySecondsLeft = null;
    this.emit();
  }

  /** Stops cleanly when app goes to background or a phone call interrupts */
  handleBackground(): void {
    if (this.state.status === 'listening') {
      this.pause();
    }
  }

  destroy(): void {
    this.shouldKeepListening = false;
    this.clearTimers();
    this.destroyRecognizer();
  }

  private emit(): void {
    this.onStateChange({ ...this.state });
  }

  private commitInterimToBuffer(): void {
    const partial = this.state.interim.trim();
    if (partial) {
      this.state.buffer = this.state.buffer.trim()
        ? `${this.state.buffer.trim()} ${partial}`
        : partial;
      this.state.interim = '';
    }
  }

  private clearTimers(): void {
    if (this.restartTimer !== null) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.inactivityTimer !== null) {
      clearTimeout(this.inactivityTimer);
      this.inactivityTimer = null;
    }
    if (this.countdownInterval !== null) {
      clearInterval(this.countdownInterval);
      this.countdownInterval = null;
    }
  }

  private resetInactivityTimer(): void {
    if (this.inactivityTimer !== null) clearTimeout(this.inactivityTimer);
    if (this.countdownInterval !== null) clearInterval(this.countdownInterval);
    this.lastActivityMs = Date.now();
    this.state.inactivitySecondsLeft = null;

    this.inactivityTimer = setTimeout(() => {
      if (!this.shouldKeepListening) return;
      this.stop();
      this.state.error = 'Voice stopped after 60s of silence. Your text is saved — tap Voice to continue.';
      this.emit();
    }, this.inactivityLimitMs);

    this.countdownInterval = setInterval(() => {
      if (!this.shouldKeepListening) return;
      const elapsed = Date.now() - this.lastActivityMs;
      const rem = Math.max(0, this.inactivityLimitMs - elapsed);
      const nextWarn = rem <= this.inactivityWarningMs ? Math.ceil(rem / 1000) : null;
      if (nextWarn !== this.state.inactivitySecondsLeft) {
        this.state.inactivitySecondsLeft = nextWarn;
        this.emit();
      }
    }, 1000);
  }

  private destroyRecognizer(): void {
    const prev = this.activeRecog;
    this.activeRecog = null;
    if (!prev) return;
    prev.onresult = null;
    prev.onerror = null;
    prev.onend = null;
    try {
      prev.abort?.();
    } catch {
      try {
        prev.stop();
      } catch {
        // ignore
      }
    }
  }

  private scheduleRestart(): void {
    if (!this.shouldKeepListening) return;
    if (this.restartTimer !== null) clearTimeout(this.restartTimer);
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (!this.shouldKeepListening) return;
      const ok = this.spawnRecognizer();
      if (!ok) {
        this.shouldKeepListening = false;
        this.clearTimers();
        this.state.status = 'error';
        this.state.error = 'Could not restart voice recognition. Please tap Voice again.';
        this.emit();
      }
    }, this.restartDelayMs);
  }

  private spawnRecognizer(): boolean {
    this.destroyRecognizer();
    const recog = this.createRecognizer();
    if (!recog) return false;

    recog.continuous = true;
    recog.interimResults = true;
    recog.lang = this.state.lang;

    recog.onresult = (event: any) => {
      if (!this.shouldKeepListening) return;
      this.resetInactivityTimer();
      let finalChunk = '';
      let interimChunk = '';
      const startIdx = typeof event?.resultIndex === 'number' ? event.resultIndex : 0;
      const results = event?.results || [];
      for (let i = startIdx; i < results.length; i++) {
        const res = results[i];
        const text = res && res[0]?.transcript ? String(res[0].transcript).trim() : '';
        if (!text) continue;
        if (res.isFinal) {
          finalChunk += (finalChunk ? ' ' : '') + text;
        } else {
          interimChunk += (interimChunk ? ' ' : '') + text;
        }
      }
      if (finalChunk) {
        this.state.buffer = this.state.buffer.trim()
          ? `${this.state.buffer.trim()} ${finalChunk}`
          : finalChunk;
      }
      this.state.interim = interimChunk;
      this.state.error = null;
      this.emit();
    };

    recog.onerror = (event: any) => {
      const err = String(event?.error || '').toLowerCase();
      // Recoverable silence / restart errors: keep listening & preserve buffer!
      if (err === 'no-speech' || err === 'aborted' || err === 'speech-timeout' || err === 'no-match') {
        return;
      }
      // Fatal errors
      this.shouldKeepListening = false;
      this.clearTimers();
      this.commitInterimToBuffer();
      this.destroyRecognizer();
      this.state.status = 'error';
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        this.state.error = 'Microphone permission denied. Allow microphone access in Settings and tap Voice again.';
      } else if (err === 'audio-capture') {
        this.state.error = 'No microphone detected or mic is busy (e.g. phone call). Please try again.';
      } else if (err === 'network') {
        this.state.error = 'No internet for cloud speech recognition. Enable offline speech pack in Android Settings or type manually.';
      } else {
        this.state.error = 'Voice input interrupted. Your text is saved — tap Voice to continue.';
      }
      this.emit();
    };

    recog.onend = () => {
      // Only restart if we are still the active recognizer and user has not tapped Stop
      if (this.activeRecog === recog) {
        this.activeRecog = null;
      }
      if (this.shouldKeepListening) {
        this.commitInterimToBuffer();
        this.emit();
        this.scheduleRestart();
      } else if (this.state.status === 'listening') {
        this.state.status = 'idle';
        this.emit();
      }
    };

    this.activeRecog = recog;
    try {
      recog.start();
      return true;
    } catch {
      this.activeRecog = null;
      return false;
    }
  }
}
