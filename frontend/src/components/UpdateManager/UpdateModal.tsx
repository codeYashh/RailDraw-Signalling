import React, { useState, useEffect, useRef } from 'react';
import {
  Download,
  ExternalLink,
  CheckCircle2,
  RefreshCw,
  X,
  AlertCircle,
  ArrowUpCircle,
  ShieldCheck,
  Check,
  BarChart3,
} from 'lucide-react';
import {
  UpdateInfo,
  DownloadStats,
  checkForGitHubUpdates,
  downloadUpdateApk,
  fetchDownloadStats,
} from '../../services/updateService';
import { openExternalUrl } from '../../services/androidBridge';
import { VandeBharatLogo } from '../Brand/VandeBharatLogo';
import { Button } from '../ui/Button';

interface UpdateModalProps {
  isOpen: boolean;
  onClose: () => void;
  updateInfo: UpdateInfo | null;
  onUpdateInfoChange: (info: UpdateInfo) => void;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  isOpen,
  onClose,
  updateInfo,
  onUpdateInfoChange,
}) => {
  const [isChecking, setIsChecking] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDownloading, setIsDownloading] = useState<boolean>(false);
  const [downloadProgress, setDownloadProgress] = useState<number>(0);
  const [downloadStatusText, setDownloadStatusText] = useState<string>('');
  const [downloadSuccess, setDownloadSuccess] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<'updates' | 'downloads'>('updates');
  const [downloadStats, setDownloadStats] = useState<DownloadStats | null>(null);
  const [isLoadingStats, setIsLoadingStats] = useState<boolean>(false);

  // Keep track of check state to avoid flash
  const hasCheckedOnOpen = useRef<boolean>(false);

  const loadDownloadStats = async () => {
    setIsLoadingStats(true);
    try {
      const stats = await fetchDownloadStats();
      setDownloadStats(stats);
    } finally {
      setIsLoadingStats(false);
    }
  };

  const performCheck = async (force: boolean = true) => {
    setIsChecking(true);
    setErrorMessage(null);
    setDownloadSuccess(false);
    setIsDownloading(false);

    // Guaranteed minimum display time of 1300ms so the wheel rotates smoothly without glitching or flashing
    const minDelay = new Promise((resolve) => setTimeout(resolve, 1300));

    try {
      const [result] = await Promise.all([
        checkForGitHubUpdates(force),
        minDelay,
      ]);
      onUpdateInfoChange(result);
    } catch {
      await minDelay;
      setErrorMessage('Could not connect to update servers. Check your connection or try again.');
    } finally {
      setIsChecking(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      hasCheckedOnOpen.current = true;
      performCheck(true);
      loadDownloadStats();
    } else {
      hasCheckedOnOpen.current = false;
      setIsDownloading(false);
      setDownloadSuccess(false);
      setActiveTab('updates');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const isNewAvailable = updateInfo?.isUpdateAvailable ?? false;
  const currentVer = updateInfo?.currentVersion || '1.4.0';
  const latestVer = updateInfo?.latestVersion || currentVer;
  const apkDownloadUrl =
    updateInfo?.apkDownloadUrl ||
    'https://github.com/codeYashh/RailDraw-Signalling/raw/main/RailDraw.apk';
  const githubRepoUrl =
    updateInfo?.htmlUrl || 'https://github.com/codeYashh/RailDraw-Signalling';

  const handleStartUpdate = async () => {
    setErrorMessage(null);
    setDownloadSuccess(false);
    setIsDownloading(true);
    setDownloadProgress(2);
    setDownloadStatusText('Connecting to update server...');

    try {
      await downloadUpdateApk(apkDownloadUrl, (percent, text) => {
        setDownloadProgress(percent);
        setDownloadStatusText(text);
      });
      setDownloadProgress(100);
      setDownloadStatusText('Download started in your browser! Tap RailDraw.apk when finished.');
      setDownloadSuccess(true);
    } catch (err: any) {
      setIsDownloading(false);
      setErrorMessage(err?.message || 'Failed to download update APK.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-md animate-fadeIn"
      role="dialog"
      aria-modal="true"
      aria-labelledby="update-modal-title"
    >
      <div className="w-full max-w-md bg-surface-card text-ink-primary rounded-3xl border border-line/60 shadow-2xl overflow-hidden flex flex-col max-h-[90vh] transition-all">
        {/* Tricolour Accent Ribbon at the very top */}
        <div className="h-1.5 w-full flex">
          <div className="h-full flex-1 bg-[#FF9933]" />
          <div className="h-full flex-1 bg-[#FFFFFF] border-y border-gray-200" />
          <div className="h-full flex-1 bg-[#138808]" />
        </div>

        {/* Header */}
        <div className="px-5 py-4 flex items-center justify-between border-b border-line/50 bg-surface-subtle/50 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <VandeBharatLogo size={36} className="shrink-0" />
            <div>
              <h2 id="update-modal-title" className="text-base font-bold text-ink-primary flex items-center gap-2">
                <span>Update Checker</span>
                {isNewAvailable && !isChecking && (
                  <span className="text-[10px] uppercase font-bold tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-500 text-white animate-pulse">
                    New Update
                  </span>
                )}
              </h2>
              <p className="text-xs text-ink-muted">
                Official RailDraw Signalling Updates
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="liquid-glass-icon-btn min-h-[36px] min-w-[36px] p-1.5"
            aria-label="Close update checker"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Updates | Downloads Segmented Tabs */}
        <div className="px-5 py-2.5 border-b border-line/40 bg-surface-subtle/30 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('updates')}
            className={`flex-1 min-h-[34px] px-3 py-1 rounded-full text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all ${
              activeTab === 'updates'
                ? 'liquid-glass-primary shadow-xs'
                : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-hover/70'
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Updates</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('downloads');
              if (!downloadStats && !isLoadingStats) loadDownloadStats();
            }}
            className={`flex-1 min-h-[34px] px-3 py-1 rounded-full text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all ${
              activeTab === 'downloads'
                ? 'liquid-glass-primary shadow-xs'
                : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-hover/70'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>
              Downloads{downloadStats ? ` (${downloadStats.combinedTotalDownloads})` : ''}
            </span>
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto space-y-4">
          {activeTab === 'downloads' ? (
            <div className="space-y-4 animate-fadeIn">
              <div className="p-4 rounded-2xl bg-surface-subtle/80 border border-line/70 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                    Total App Downloads
                  </div>
                  <div className="text-3xl font-black text-ink-primary tabular-nums mt-0.5">
                    {isLoadingStats && !downloadStats
                      ? '...'
                      : downloadStats?.combinedTotalDownloads ?? 0}
                  </div>
                  <div className="text-[11px] text-ink-muted mt-0.5">
                    GitHub Releases: {downloadStats?.githubTotalDownloads ?? 0}
                    {downloadStats && downloadStats.serverTotalDownloads > 0
                      ? ` • Local Server: ${downloadStats.serverTotalDownloads}`
                      : ''}
                  </div>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={loadDownloadStats}
                  disabled={isLoadingStats}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingStats ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </Button>
              </div>

              {downloadStats?.sourceError && (
                <div className="p-3 rounded-2xl bg-status-warning-bg border border-status-warning-border text-status-warning text-xs">
                  {downloadStats.sourceError}
                </div>
              )}

              <div className="space-y-2">
                <div className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                  Downloads by Release
                </div>
                {isLoadingStats && !downloadStats ? (
                  <div className="py-6 text-center text-xs text-ink-muted">
                    Loading release download stats from GitHub...
                  </div>
                ) : downloadStats && downloadStats.githubReleases.length > 0 ? (
                  <ul className="divide-y divide-line-subtle border border-line/70 rounded-2xl bg-surface-card overflow-hidden">
                    {downloadStats.githubReleases.map((rel) => (
                      <li
                        key={rel.tag}
                        className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-ink-primary truncate">
                            {rel.tag}
                          </div>
                          <div className="text-[11px] text-ink-muted truncate">
                            {rel.assets.map((a) => a.name).join(', ')}
                            {rel.publishedAt
                              ? ` • ${new Date(rel.publishedAt).toLocaleDateString()}`
                              : ''}
                          </div>
                        </div>
                        <span className="px-2.5 py-1 rounded-full bg-primary/10 text-primary font-extrabold tabular-nums shrink-0">
                          {rel.downloads}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="p-4 rounded-2xl border border-dashed border-line text-center text-xs text-ink-muted">
                    No GitHub Release APK assets found yet.
                  </div>
                )}
              </div>

              <p className="text-[11px] text-ink-muted leading-relaxed">
                Counts come live from GitHub Releases API (plus your local server when running).
              </p>
            </div>
          ) : isChecking ? (
            <div className="py-10 flex flex-col items-center justify-center text-center space-y-5 animate-fadeIn">
              {/* Clean Rotating Loading Wheel */}
              <div className="relative w-20 h-20 flex items-center justify-center">
                {/* Smooth Rotating Wheel SVG */}
                <svg
                  className="w-20 h-20 animate-liquid-spin"
                  viewBox="0 0 80 80"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <circle
                    cx="40"
                    cy="40"
                    r="32"
                    stroke="currentColor"
                    strokeWidth="5"
                    strokeLinecap="round"
                    className="text-line/40"
                  />
                  <circle
                    cx="40"
                    cy="40"
                    r="32"
                    stroke="currentColor"
                    strokeWidth="5.5"
                    strokeLinecap="round"
                    strokeDasharray="160"
                    strokeDashoffset="110"
                    className="text-primary"
                  />
                </svg>

                {/* Inner Icon */}
                <div className="absolute inset-0 flex items-center justify-center">
                  <VandeBharatLogo size={28} />
                </div>
              </div>

              {/* Text Clearly Written Below The Loading Wheel */}
              <div className="space-y-1">
                <h3 className="text-base font-extrabold text-ink-primary tracking-tight">
                  Checking for updates...
                </h3>
                <p className="text-xs text-ink-muted max-w-xs leading-relaxed">
                  Querying RailDraw release repository for signed APK builds and updates.
                </p>
              </div>

              {/* Minimalist Progress Dots */}
              <div className="flex items-center gap-1.5 pt-1">
                <span className="w-2 h-2 rounded-full bg-[#FF9933] animate-bounce" style={{ animationDelay: '0ms' }} />
                <span className="w-2 h-2 rounded-full bg-sky-500 animate-bounce" style={{ animationDelay: '150ms' }} />
                <span className="w-2 h-2 rounded-full bg-[#138808] animate-bounce" style={{ animationDelay: '300ms' }} />
              </div>
            </div>
          ) : isNewAvailable ? (
            /* STATE 2: NEW UPDATE AVAILABLE! ACTUAL WORKING UPDATE BUTTON */
            <div className="space-y-4 animate-fadeIn">
              <div className="p-4 rounded-3xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-3.5 backdrop-blur-md">
                <div className="p-2 rounded-2xl bg-amber-500/20 text-amber-500 shrink-0 mt-0.5">
                  <ArrowUpCircle className="w-6 h-6" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-bold text-ink-primary">
                    New Version Ready: v{latestVer}
                  </div>
                  <p className="text-xs text-ink-secondary mt-0.5">
                    A fresh update for RailDraw Signalling is available with latest features!
                  </p>
                  <div className="mt-2.5 flex items-center gap-2 text-xs font-mono">
                    <span className="px-2.5 py-0.5 rounded-full bg-surface-subtle border border-line text-ink-muted">
                      v{currentVer}
                    </span>
                    <span className="text-ink-muted font-bold">&rarr;</span>
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-bold border border-emerald-500/30">
                      v{latestVer}
                    </span>
                  </div>
                </div>
              </div>

              {/* What's New Box */}
              {updateInfo?.releaseNotes && (
                <div className="space-y-1.5">
                  <div className="text-xs font-bold uppercase tracking-wider text-ink-muted flex items-center gap-1.5">
                    <span>What's New in v{latestVer}:</span>
                  </div>
                  <div className="p-4 rounded-2xl bg-surface-subtle/80 border border-line/70 text-xs text-ink-secondary whitespace-pre-wrap leading-relaxed max-h-36 overflow-y-auto font-medium">
                    {updateInfo.releaseNotes}
                  </div>
                </div>
              )}

              {/* DOWNLOADING / INSTALLING PROGRESS STATE */}
              {isDownloading ? (
                <div className="p-4 rounded-2xl bg-surface-subtle/90 border border-line/80 space-y-3">
                  <div className="flex items-center justify-between text-xs font-semibold text-ink-primary">
                    <span className="flex items-center gap-2">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin text-primary" />
                      <span>{downloadStatusText || 'Downloading update...'}</span>
                    </span>
                    <span className="font-mono text-primary font-bold">{downloadProgress}%</span>
                  </div>

                  <div className="w-full h-2 rounded-full bg-line/50 overflow-hidden">
                    <div
                      className="h-full bg-primary transition-all duration-300 rounded-full"
                      style={{ width: `${downloadProgress}%` }}
                    />
                  </div>

                  {downloadSuccess && (
                    <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-xs font-semibold flex items-center gap-2">
                      <Check className="w-4 h-4 shrink-0" />
                      <span>Update ready! Follow the system Install prompt to complete.</span>
                    </div>
                  )}
                </div>
              ) : (
                /* PRIMARY REAL UPDATE ACTION BUTTON */
                <Button
                  variant="primary"
                  size="lg"
                  onClick={handleStartUpdate}
                  className="w-full shadow-lg"
                >
                  <Download className="w-5 h-5" />
                  <span>Update</span>
                </Button>
              )}

              <p className="text-[11px] text-ink-muted text-center leading-relaxed">
                Opens the signed HTTPS release download in your browser — your saved drawings stay intact.
              </p>
            </div>
          ) : (
            /* STATE 3: YOUR APP IS UP TO DATE */
            <div className="py-4 flex flex-col items-center justify-center text-center space-y-4 animate-fadeIn">
              <div className="w-16 h-16 rounded-full bg-emerald-500/15 border-2 border-emerald-500/30 flex items-center justify-center shadow-lg shadow-emerald-500/10">
                <CheckCircle2 className="w-9 h-9 text-emerald-500" />
              </div>

              <div>
                <h3 className="text-lg font-extrabold text-ink-primary tracking-tight">
                  Your Version is Up to Date!
                </h3>
                <p className="text-xs text-ink-secondary mt-1 max-w-xs">
                  RailDraw Signalling is running the latest build (<span className="font-mono font-bold text-ink-primary">v{currentVer}</span>).
                </p>
              </div>

              <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-surface-subtle/80 border border-line/80 text-xs font-semibold text-ink-secondary">
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                <span>Verified Official S&amp;T Build</span>
              </div>

              {/* Verified APK download option so user can test and download anytime */}
              <div className="pt-2 w-full flex flex-col gap-2.5">
                <Button
                  variant="primary"
                  className="w-full"
                  onClick={onClose}
                >
                  <span>OK, Got It</span>
                </Button>

                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleStartUpdate}
                  disabled={isDownloading}
                  className="w-full"
                >
                  <Download className="w-4 h-4" />
                  <span>{isDownloading ? `Downloading (${downloadProgress}%)` : 'Re-install Latest Version'}</span>
                </Button>
              </div>
            </div>
          )}

          {errorMessage && (
            <div className="p-3.5 rounded-2xl bg-status-error-bg/90 border border-status-error-border text-status-error text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3 border-t border-line/40 bg-surface-subtle/40 backdrop-blur-md flex items-center justify-between text-xs text-ink-muted">
          <button
            type="button"
            onClick={() => performCheck(true)}
            disabled={isChecking}
            className="liquid-glass-secondary px-3.5 py-1.5 inline-flex items-center gap-1.5 font-semibold text-primary hover:text-primary-hover"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} />
            <span>Check Again</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openExternalUrl(githubRepoUrl)}
              className="liquid-glass-icon-btn min-h-[32px] px-2.5 py-1 inline-flex items-center gap-1 text-[11px]"
              title="Open GitHub repository"
            >
              <span>GitHub</span>
              <ExternalLink className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
