import React from 'react';
import { ArrowUpCircle, Download, X } from 'lucide-react';
import { UpdateInfo } from '../../services/updateService';
import { Button } from '../ui/Button';

interface UpdatePromptBannerProps {
  updateInfo: UpdateInfo;
  onUpdateNow: () => void;
  onViewDetails: () => void;
  onDismiss: () => void;
}

export const UpdatePromptBanner: React.FC<UpdatePromptBannerProps> = ({
  updateInfo,
  onUpdateNow,
  onViewDetails,
  onDismiss,
}) => {
  const firstNoteLine = (updateInfo.releaseNotes || '')
    .split('\n')
    .map((l) => l.replace(/^[•\-*]\s*/, '').trim())
    .find(Boolean);

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-3 right-3 sm:left-auto sm:right-5 sm:bottom-5 sm:max-w-sm z-40 animate-fadeIn"
    >
      <div className="rounded-3xl bg-surface-card/95 backdrop-blur-xl border border-emerald-500/40 shadow-2xl overflow-hidden">
        {/* Top subtle emerald accent */}
        <div className="h-1 w-full bg-gradient-to-r from-[#FF9933] via-emerald-500 to-sky-500" />

        <div className="p-4 space-y-3">
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
                <ArrowUpCircle className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-ink-primary flex items-center gap-1.5 flex-wrap">
                  <span>Update Available</span>
                  <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                    v{updateInfo.latestVersion}
                  </span>
                </div>
                <p className="text-[11px] text-ink-muted mt-0.5">
                  Installed v{updateInfo.currentVersion} &rarr; v{updateInfo.latestVersion} ready to download in-app
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onDismiss}
              className="p-1 rounded-full text-ink-muted hover:text-ink-primary hover:bg-surface-hover shrink-0"
              aria-label="Remind me later"
              title="Remind me later"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {firstNoteLine && (
            <button
              type="button"
              onClick={onViewDetails}
              className="w-full text-left px-3 py-2 rounded-2xl bg-surface-subtle/80 border border-line/60 text-[11px] text-ink-secondary line-clamp-2 hover:border-primary/40 transition-colors"
            >
              {firstNoteLine}
            </button>
          )}

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={onDismiss}
              className="flex-1"
            >
              <span>Later</span>
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={onUpdateNow}
              className="flex-[1.6] shadow-md"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Update Now</span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
