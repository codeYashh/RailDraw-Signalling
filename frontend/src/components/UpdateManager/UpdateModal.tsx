import React, { useState, useEffect, useCallback } from 'react';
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
  UpdateInstallStage,
  DownloadStats,
  checkForGitHubUpdates,
  downloadUpdateApk,
  fetchDownloadStats,
} from '../../services/updateService';
import {
  hasInAppUpdater,
  openApkInstallPermissionSettings,
  openExternalUrl,
  retryPendingApkInstall,
} from '../../services/androidBridge';
import { APP_VERSION } from '../../constants/version';
import { VandeBharatLogo } from '../Brand/VandeBharatLogo';
import { Button } from '../ui/Button';

interface UpdateModalProps {
  isOpen: boolean;
  onClose: () => void;
  updateInfo: UpdateInfo | null;
  onUpdateInfoChange: (info: UpdateInfo) => void;
  autoStartDownload?: boolean;
  onConsumeAutoStart?: () => void;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  isOpen,
  onClose,
  updateInfo,
  onUpdateInfoChange,
  autoStartDownload = false,
  onConsumeAutoStart,
}) => {
  const [isChecking, setIsChecking] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDownloading, setIsDownloading] = useState<boolean>(false);
  const [downloadProgress, setDownloadProgress] = useState<number>(0);
  const [downloadStatusText, setDownloadStatusText] = useState<string>('');
  const [downloadSuccess, setDownloadSuccess] = useState<boolean>(false);
  const [installStage, setInstallStage] = useState<UpdateInstallStage>('idle');
  const [activeTab, setActiveTab] = useState<'updates' | 'downloads'>('updates');
  const [downloadStats, setDownloadStats] = useState<DownloadStats | null>(null);
  const [isLoadingStats, setIsLoadingStats] = useState<boolean>(false);

  const loadDownloadStats = useCallback(async (forceRefresh: boolean = false) => {
    setIsLoadingStats(true);
    try {
      const stats = await fetchDownloadStats(forceRefresh);
      setDownloadStats(stats);
    } finally {
      setIsLoadingStats(false);
    }
  }, []);

  const performCheck = useCallback(
    async (force: boolean = true) => {
      setIsChecking(true);
      setErrorMessage(null);
      setDownloadSuccess(false);
      setIsDownloading(false);
      setInstallStage('idle');

      // Short minimum display time (300ms) so the spinner feels responsive without flashing
      const minDelay = new Promise((resolve) => setTimeout(resolve, 300));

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
    },
    [onUpdateInfoChange]
  );

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const minDelay = new Promise((resolve) => setTimeout(resolve, 300));

    Promise.all([checkForGitHubUpdates(true), minDelay])
      .then(([result]) => {
        if (cancelled) return;
        onUpdateInfoChange(result);
        setErrorMessage(null);
        setIsChecking(false);
      })
      .catch(() => {
        if (cancelled) return;
        setErrorMessage('Could not connect to update servers. Check your connection or try again.');
        setIsChecking(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, onUpdateInfoChange]);

  const handleClose = () => {
    setIsDownloading(false);
    setDownloadSuccess(false);
    setInstallStage('idle');
    setActiveTab('updates');
    setIsChecking(true);
    onClose();
  };

  // Listen for automatic installer launch after user returns from Android Unknown Apps permission screen
  useEffect(() => {
    if (!isOpen || installStage !== 'needs_permission') return;
    const prev = window.__onUpdateDownloadProgress;
    window.__onUpdateDownloadProgress = (percent, status, done, error, rawStage) => {
      setDownloadProgress(Math.max(0, Math.min(100, Number(percent) || 0)));
      if (status) setDownloadStatusText(status);
      if (error) {
        setIsDownloading(false);
        setDownloadSuccess(false);
        setInstallStage('error');
        setErrorMessage(status || 'Could not launch Android installer.');
      } else if (rawStage === 'installing' || done) {
        setIsDownloading(false);
        setDownloadSuccess(true);
        setInstallStage('installing');
      }
    };
    return () => {
      window.__onUpdateDownloadProgress = prev;
    };
  }, [isOpen, installStage]);

  if (!isOpen) return null;

  const isNewAvailable = updateInfo?.isUpdateAvailable ?? false;
  const isNetworkError = Boolean(updateInfo?.networkError && updateInfo?.checkedVia === 'mock');
  const currentVer = updateInfo?.currentVersion || APP_VERSION;
  const latestVer = updateInfo?.latestVersion || currentVer;
  const apkDownloadUrl =
    updateInfo?.apkDownloadUrl ||
    'https://github.com/codeYashh/RailDraw-Signalling/raw/main/RailDraw.apk';
  const githubRepoUrl =
    updateInfo?.htmlUrl || 'https://github.com/codeYashh/RailDraw-Signalling';

  const isNativeInApp = hasInAppUpdater();

  const handleStartUpdate = useCallback(async (overrideUrl?: string) => {
    const targetUrl =
      overrideUrl ||
      updateInfo?.apkDownloadUrl ||
      'https://github.com/codeYashh/RailDraw-Signalling/raw/main/RailDraw.apk';
    setErrorMessage(null);
    setDownloadSuccess(false);
    setIsDownloading(true);
    setInstallStage('downloading');
    setDownloadProgress(2);
    setDownloadStatusText('Connecting securely to update server...');

    try {
      const res = await downloadUpdateApk(targetUrl, (percent, text, stage) => {
        setDownloadProgress(percent);
        setDownloadStatusText(text);
        if (stage) setInstallStage(stage);
      });
      if (!res.ok) {
        setIsDownloading(false);
        setDownloadSuccess(false);
        setInstallStage('error');
        setErrorMessage(res.message || 'Failed to download update APK.');
        return;
      }
      setDownloadProgress(100);
      setDownloadStatusText(res.message);
      setInstallStage(res.stage);
      setDownloadSuccess(true);
      setIsDownloading(false);
    } catch (err: any) {
      setIsDownloading(false);
      setDownloadSuccess(false);
      setInstallStage('error');
      setErrorMessage(err?.message || 'Failed to download update APK.');
    }
  }, [updateInfo?.apkDownloadUrl]);

  useEffect(() => {
    if (!isOpen || !autoStartDownload || isChecking || isDownloading) return;
    if (updateInfo?.isUpdateAvailable) {
      onConsumeAutoStart?.();
      handleStartUpdate(updateInfo.apkDownloadUrl);
    }
  }, [isOpen, autoStartDownload, isChecking, isDownloading, updateInfo, onConsumeAutoStart, handleStartUpdate]);

  const handleRetryInstall = () => {
    setErrorMessage(null);
    const res = retryPendingApkInstall();
    if (!res.ok) {
      handleStartUpdate();
    } else {
      setInstallStage('installing');
      setDownloadStatusText('Update ready! Tap Install/Update on the Android prompt.');
      setDownloadSuccess(true);
    }
  };

  const renderInAppProgressCard = () => {
    const showCard =
      isDownloading ||
      installStage === 'needs_permission' ||
      installStage === 'installing' ||
      installStage === 'downloaded';
    if (!showCard) return null;

    const stepDownloadDone =
      installStage === 'verifying' ||
      installStage === 'needs_permission' ||
      installStage === 'installing' ||
      installStage === 'downloaded';
    const stepVerifyDone =
      installStage === 'needs_permission' ||
      installStage === 'installing' ||
      installStage === 'downloaded';
    const stepInstallDone =
      installStage === 'installing' || installStage === 'downloaded';

    return (
      <div className="p-4 rounded-2xl bg-surface-subtle/90 border border-line/80 space-y-3 text-left">
        <div className="flex items-center justify-between text-xs font-semibold text-ink-primary gap-2">
          <span className="flex items-center gap-2 min-w-0">
            {isDownloading ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-primary shrink-0" />
            ) : (
              <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            )}
            <span className="truncate">{downloadStatusText || 'Updating inside RailDraw...'}</span>
          </span>
          <span className="font-mono text-primary font-bold shrink-0">{downloadProgress}%</span>
        </div>

        <div className="w-full h-2 rounded-full bg-line/50 overflow-hidden">
          <div
            className={`h-full transition-all duration-300 rounded-full ${
              stepInstallDone ? 'bg-emerald-500' : 'bg-primary'
            }`}
            style={{ width: `${downloadProgress}%` }}
          />
        </div>

        <div className="grid grid-cols-3 gap-1.5 text-[10px] font-bold text-center">
          <div
            className={`py-1 px-2 rounded-lg border ${
              stepDownloadDone
                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                : 'bg-primary/10 border-primary/30 text-primary'
            }`}
          >
            1. Download
          </div>
          <div
            className={`py-1 px-2 rounded-lg border ${
              stepVerifyDone
                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                : installStage === 'verifying'
                  ? 'bg-primary/10 border-primary/30 text-primary'
                  : 'bg-surface-card/60 border-line/60 text-ink-muted'
            }`}
          >
            2. Verify
          </div>
          <div
            className={`py-1 px-2 rounded-lg border ${
              stepInstallDone
                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                : installStage === 'needs_permission'
                  ? 'bg-amber-500/15 border-amber-500/30 text-amber-600 dark:text-amber-400'
                  : 'bg-surface-card/60 border-line/60 text-ink-muted'
            }`}
          >
            3. Install
          </div>
        </div>

        {installStage === 'needs_permission' && (
          <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/30 text-xs space-y-2">
            <div className="font-semibold text-amber-700 dark:text-amber-300">
              Enable "Allow from this source" in Android Settings, then tap Install Update below.
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={openApkInstallPermissionSettings}
                className="flex-1"
              >
                <span>Open Settings</span>
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleRetryInstall}
                className="flex-1"
              >
                <span>Install Update</span>
              </Button>
            </div>
          </div>
        )}

        {(installStage === 'installing' || installStage === 'downloaded') && downloadSuccess && (
          <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-xs font-semibold space-y-2">
            <div className="flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              <span>
                {isNativeInApp
                  ? 'Update verified! Tap Update on the Android prompt to finish.'
                  : downloadStatusText || 'RailDraw.apk downloaded inside the app.'}
              </span>
            </div>
            {isNativeInApp && (
              <Button
                variant="secondary"
                size="sm"
                onClick={handleRetryInstall}
                className="w-full"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Launch Installer Again</span>
              </Button>
            )}
          </div>
        )}
      </div>
    );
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
            onClick={handleClose}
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
                  onClick={() => loadDownloadStats(true)}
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
              {renderInAppProgressCard()}

              {!isDownloading && installStage !== 'needs_permission' && (
                /* PRIMARY REAL UPDATE ACTION BUTTON */
                <Button
                  variant="primary"
                  size="lg"
                  onClick={installStage === 'installing' && isNativeInApp ? handleRetryInstall : () => handleStartUpdate(apkDownloadUrl)}
                  className="w-full shadow-lg"
                >
                  <Download className="w-5 h-5" />
                  <span>
                    {installStage === 'installing' && isNativeInApp
                      ? 'Install Downloaded Update'
                      : 'Update Now'}
                  </span>
                </Button>
              )}

              <p className="text-[11px] text-ink-muted text-center leading-relaxed">
                {isNativeInApp
                  ? 'Downloads, verifies signature, and updates directly inside RailDraw — your saved drawings stay intact.'
                  : 'Downloads the signed HTTPS RailDraw APK directly — your saved drawings stay intact.'}
              </p>
            </div>
          ) : isNetworkError ? (
            /* STATE 3A: COULD NOT REACH UPDATE SERVERS */
            <div className="py-4 flex flex-col items-center justify-center text-center space-y-4 animate-fadeIn">
              <div className="w-16 h-16 rounded-full bg-amber-500/15 border-2 border-amber-500/30 flex items-center justify-center shadow-lg shadow-amber-500/10">
                <AlertCircle className="w-9 h-9 text-amber-500" />
              </div>

              <div>
                <h3 className="text-lg font-extrabold text-ink-primary tracking-tight">
                  Could Not Check for Updates
                </h3>
                <p className="text-xs text-ink-secondary mt-1 max-w-xs">
                  Unable to reach GitHub update servers right now (installed <span className="font-mono font-bold text-ink-primary">v{currentVer}</span>). Check your internet connection and tap Check Again.
                </p>
              </div>

              <div className="pt-2 w-full flex flex-col gap-2.5">
                {renderInAppProgressCard()}

                <Button
                  variant="primary"
                  className="w-full"
                  onClick={() => performCheck(true)}
                  disabled={isDownloading}
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Check Again</span>
                </Button>

                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleStartUpdate(apkDownloadUrl)}
                  disabled={isDownloading}
                  className="w-full"
                >
                  <Download className="w-4 h-4" />
                  <span>
                    {isDownloading
                      ? `Downloading (${downloadProgress}%)`
                      : isNativeInApp
                        ? 'Download & Update Inside App'
                        : 'Download Latest APK'}
                  </span>
                </Button>
              </div>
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

              <div className="w-full">
                {renderInAppProgressCard()}
              </div>

              {/* Verified APK download option so user can test and download anytime */}
              <div className="pt-2 w-full flex flex-col gap-2.5">
                <Button
                  variant="primary"
                  className="w-full"
                  onClick={handleClose}
                >
                  <span>OK, Got It</span>
                </Button>

                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleStartUpdate(apkDownloadUrl)}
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
