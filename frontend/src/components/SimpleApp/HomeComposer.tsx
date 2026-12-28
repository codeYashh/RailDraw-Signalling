import React, { useEffect, useRef, useState } from 'react';
import { Menu, Sun, Moon, Mic, MicOff, ArrowRight, AlertCircle, Radio, RefreshCw, ScanLine, HelpCircle } from 'lucide-react';
import { UI_LIMITS } from '../../constants/uiConstants';
import { DimensionProposal } from '../../services/promptParser';
import { DrawingProject } from '../../types/drawing';
import { Button } from '../ui/Button';
import { DimensionApprovalCard } from '../ui/DimensionApprovalCard';

interface HomeComposerProps {
  isDark: boolean;
  onToggleTheme: () => void;
  onOpenHistory: () => void;
  historyCount: number;
  promptText: string;
  onPromptChange: (value: string) => void;
  isListening: boolean;
  voiceStatus?: 'idle' | 'listening' | 'paused' | 'error';
  voiceLang?: 'en-IN' | 'hi-IN';
  voiceInterim?: string;
  inactivitySecondsLeft?: number | null;
  onToggleMic: () => void;
  onPauseOrResumeMic?: () => void;
  onToggleVoiceLang?: () => void;
  onClearPrompt?: () => void;
  onGenerate: () => void;
  errorMessage: string | null;
  showOpenMicSettings?: boolean;
  onOpenMicSettings?: () => void;
  dimensionProposal: DimensionProposal | null;
  onApproveDimensionProposal: (approvedProject: DrawingProject, label: string) => void;
  onDismissDimensionProposal: () => void;
  onOpenUpdates?: () => void;
  isUpdateAvailable?: boolean;
  onUploadSketch?: () => void;
  onDropSketchFile?: (file: File) => void;
  onOpenHelp?: () => void;
}

export const HomeComposer: React.FC<HomeComposerProps> = ({
  isDark,
  onToggleTheme,
  onOpenHistory,
  historyCount,
  promptText,
  onPromptChange,
  isListening,
  voiceStatus = 'idle',
  voiceLang = 'en-IN',
  voiceInterim = '',
  inactivitySecondsLeft = null,
  onToggleMic,
  onPauseOrResumeMic,
  onToggleVoiceLang,
  onClearPrompt,
  onGenerate,
  errorMessage,
  showOpenMicSettings = false,
  onOpenMicSettings,
  dimensionProposal,
  onApproveDimensionProposal,
  onDismissDimensionProposal,
  onOpenUpdates,
  isUpdateAvailable,
  onUploadSketch,
  onDropSketchFile,
  onOpenHelp,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const hasPrompt = promptText.trim().length > 0;

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, UI_LIMITS.MAX_COMPOSER_HEIGHT_PX)}px`;
  }, [promptText]);

  return (
    <div className="min-h-[100dvh] flex flex-col bg-surface-page text-ink-primary relative overflow-hidden">
      {/* Top Controls Bar with Frosted Glass Header */}
      <header className="glass-header sticky top-0 z-20 px-3 sm:px-5 py-2.5 flex items-center justify-between">
        <button
          type="button"
          onClick={onOpenHistory}
          className="relative liquid-glass-icon-btn min-h-[42px] min-w-[42px]"
          aria-label="Open saved drawings"
          title="Saved drawings"
        >
          <Menu className="w-5 h-5" />
          {historyCount > 0 && (
            <span
              className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full bg-accent-solid ring-2 ring-white dark:ring-gray-900"
              aria-hidden="true"
            />
          )}
        </button>

        <div className="flex items-center justify-center">
          <span className="text-lg font-extrabold tracking-tight text-ink-primary select-none">
            RailDraw
          </span>
        </div>

        <div className="flex items-center gap-2">
          {onOpenUpdates && (
            <button
              type="button"
              onClick={onOpenUpdates}
              className="relative liquid-glass-secondary px-3.5 py-1.5 inline-flex items-center gap-1.5 text-xs font-bold"
              title="Check for software updates"
              aria-label="Check for software updates"
            >
              <RefreshCw className="w-3.5 h-3.5 text-primary" />
              <span className="hidden xs:inline">Updates</span>
              {isUpdateAvailable && (
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping absolute -top-0.5 -right-0.5" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            className="liquid-glass-icon-btn min-h-[40px] min-w-[40px]"
            aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-sky-600" />}
          </button>
        </div>
      </header>

      {/* Main Drafting Workspace - Centered with Liquid Glass Styling */}
      <main className="flex-1 flex flex-col justify-center w-full max-w-xl mx-auto px-4 pt-16 pb-4 sm:pt-20 sm:pb-6 relative z-10">
        {/* Let's Create - Centered in Bigger Fonts with No Emojis */}
        <div className="text-center mb-10 sm:mb-12">
          <h1 className="text-[2.625rem] leading-[1.1] sm:text-5xl md:text-6xl font-black tracking-tight text-ink-primary">
            Let's Create
          </h1>
          <p className="mt-2.5 text-xs sm:text-sm text-ink-muted font-medium">
            Speak, type, or upload a hand sketch to generate signalling cable route plans
          </p>
        </div>

        {/* Prompt Giving Area - Liquid Glass Card with Soft Rounded Corners */}
        <section
          aria-label="Route specification prompt"
          onDragOver={(e) => {
            if (!onDropSketchFile) return;
            e.preventDefault();
            setIsDraggingFile(true);
          }}
          onDragLeave={() => setIsDraggingFile(false)}
          onDrop={(e) => {
            if (!onDropSketchFile) return;
            e.preventDefault();
            setIsDraggingFile(false);
            const file = e.dataTransfer.files?.[0];
            if (file && file.type.startsWith('image/')) {
              onDropSketchFile(file);
            }
          }}
          className={`mt-2 sm:mt-4 glass-panel rounded-3xl shadow-2xl overflow-hidden transition-all duration-300 border ${
            isDraggingFile ? 'border-primary ring-2 ring-primary/40 scale-[1.01]' : 'border-line/60'
          }`}
        >
          <div className="p-4 sm:p-5">
            <textarea
              id="route-prompt-input"
              ref={textareaRef}
              rows={3}
              value={promptText}
              onChange={(e) => onPromptChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  onGenerate();
                }
              }}
              placeholder="Type.."
              aria-invalid={Boolean(errorMessage)}
              className="w-full glass-input rounded-2xl p-4 sm:p-5 text-sm sm:text-base text-ink-primary placeholder:text-ink-muted resize-none leading-relaxed focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30 transition-all font-medium"
            />

            {/* Live Listening / Paused Indicator with Partial Preview & Controls */}
            {(isListening || voiceStatus === 'paused') && (
              <div className="mt-3 space-y-2">
                <div
                  className={`px-3.5 py-2.5 rounded-2xl border text-xs font-semibold flex items-center justify-between gap-2 backdrop-blur-md ${
                    isListening
                      ? 'bg-status-error-bg/80 border-status-error-border text-status-error'
                      : 'bg-amber-500/10 border-amber-500/35 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Radio className={`w-4 h-4 shrink-0 ${isListening ? 'animate-spin' : ''}`} />
                    <span className="truncate">
                      {isListening
                        ? inactivitySecondsLeft !== null
                          ? `Listening… auto-stop in ${inactivitySecondsLeft}s`
                          : 'Listening… take your time'
                        : 'Paused — tap Resume to continue'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {onPauseOrResumeMic && (
                      <button
                        type="button"
                        onClick={onPauseOrResumeMic}
                        className="px-2.5 py-1 rounded-full bg-surface-card border border-line/70 text-ink-primary text-[11px] font-bold hover:bg-surface-hover"
                      >
                        {isListening ? 'Pause' : 'Resume'}
                      </button>
                    )}
                    {onToggleVoiceLang && (
                      <button
                        type="button"
                        onClick={onToggleVoiceLang}
                        className="px-2 py-1 rounded-full bg-surface-card border border-line/70 text-primary text-[11px] font-bold hover:bg-surface-hover"
                        title="Switch voice language between English (India) and Hindi"
                      >
                        {voiceLang === 'hi-IN' ? 'हिं' : 'EN'}
                      </button>
                    )}
                  </div>
                </div>
                {voiceInterim && (
                  <p className="px-3 text-xs italic text-ink-muted">
                    Hearing: “{voiceInterim}”
                  </p>
                )}
              </div>
            )}

            {/* Quick Language & Clear Bar when idle with text */}
            {!isListening && voiceStatus !== 'paused' && hasPrompt && onClearPrompt && (
              <div className="mt-2.5 flex items-center justify-end gap-2">
                {onToggleVoiceLang && (
                  <button
                    type="button"
                    onClick={onToggleVoiceLang}
                    className="px-2.5 py-1 rounded-full border border-line/70 bg-surface-card text-[11px] font-bold text-primary hover:bg-surface-hover"
                  >
                    Voice: {voiceLang === 'hi-IN' ? 'Hindi' : 'English (IN)'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClearPrompt}
                  className="px-2.5 py-1 rounded-full border border-line/70 bg-surface-card text-[11px] font-bold text-ink-muted hover:text-status-error hover:border-status-error-border"
                >
                  Clear
                </button>
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="mt-3 px-4 py-2.5 rounded-2xl border border-status-error-border bg-status-error-bg/90 text-status-error text-xs font-medium flex items-start gap-2 backdrop-blur-md"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="flex-1 space-y-2">
                  <span className="block">{errorMessage}</span>
                  {showOpenMicSettings && onOpenMicSettings && (
                    <button
                      type="button"
                      onClick={onOpenMicSettings}
                      className="px-3 py-1 rounded-full bg-surface-card border border-status-error-border text-status-error font-bold text-[11px] hover:bg-surface-hover"
                    >
                      Open App Settings
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="px-4 sm:px-5 py-4 border-t border-line/50 bg-surface-subtle/50 backdrop-blur-md space-y-3.5">
            {/* Row 1: Clean 2-column input mode buttons */}
            <div className="grid grid-cols-2 gap-3">
              <Button
                variant={isListening ? 'danger' : 'secondary'}
                onClick={onToggleMic}
                aria-pressed={isListening}
                className="w-full min-h-[46px] justify-center gap-2 rounded-2xl text-sm font-semibold shadow-sm"
              >
                {isListening ? (
                  <MicOff className="w-4 h-4 shrink-0" />
                ) : (
                  <Mic className="w-4 h-4 text-primary shrink-0" />
                )}
                <span>{isListening ? 'Stop' : 'Voice'}</span>
              </Button>

              {onUploadSketch && (
                <Button
                  variant="secondary"
                  onClick={onUploadSketch}
                  title="Scan a hand sketch on plain paper (100% offline)"
                  className="w-full min-h-[46px] justify-center gap-2 rounded-2xl text-sm font-semibold shadow-sm"
                >
                  <ScanLine className="w-4 h-4 text-primary shrink-0" />
                  <span>Sketch</span>
                </Button>
              )}
            </div>

            {/* Row 2: Prominent full-width Generate button + Help link */}
            <div className="flex items-center gap-2.5">
              <Button
                variant="primary"
                onClick={onGenerate}
                disabled={!hasPrompt}
                className="flex-1 min-h-[52px] rounded-2xl text-base font-extrabold tracking-wide shadow-lg hover:shadow-xl active:scale-[0.99] transition-all justify-center gap-2.5"
              >
                <span>Generate Diagram</span>
                <ArrowRight className="w-5 h-5" />
              </Button>

              {onOpenHelp && (
                <button
                  type="button"
                  onClick={onOpenHelp}
                  title="Sketching convention & example"
                  aria-label="Sketching help"
                  className="min-h-[52px] min-w-[52px] rounded-2xl border border-line/70 bg-surface-card hover:bg-surface-hover text-primary flex items-center justify-center shadow-sm transition-all shrink-0"
                >
                  <HelpCircle className="w-5 h-5" />
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Dimension Reconciliation Approval Card with Rounded Glass Effect */}
        {dimensionProposal && (
          <div className="mt-4">
            <DimensionApprovalCard
              proposal={dimensionProposal}
              onApprove={onApproveDimensionProposal}
              onDismiss={onDismissDimensionProposal}
            />
          </div>
        )}
      </main>

      <footer className="px-4 py-3.5 border-t border-line/40 text-center relative z-10 flex flex-col items-center justify-center">
        <p className="text-xs sm:text-sm font-semibold text-ink-primary tracking-wide">
          Designed and Crafted by Yash
        </p>
        <p className="text-[11px] sm:text-xs text-ink-muted mt-0.5">
          Offline Indian Railways S&amp;T Drafting Tool
        </p>
      </footer>
    </div>
  );
};
