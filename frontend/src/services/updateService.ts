import {
  APP_VERSION,
  GITHUB_API_LATEST_RELEASE,
  GITHUB_API_RELEASES,
  GITHUB_REPO_URL,
  GITHUB_RAW_APK_URL,
  GITHUB_RAW_VERSION_JSON,
  GITHUB_REPO_OWNER,
  GITHUB_REPO_NAME,
} from '../constants/version';
import { getInstalledAppVersion } from './androidBridge';

export type UpdateInstallStage =
  | 'idle'
  | 'downloading'
  | 'verifying'
  | 'needs_permission'
  | 'installing'
  | 'downloaded'
  | 'error';

export interface UpdateInfo {
  currentVersion: string;
  latestVersion: string;
  releaseName: string;
  releaseNotes: string;
  publishedAt: string;
  htmlUrl: string;
  apkDownloadUrl: string;
  isUpdateAvailable: boolean;
  lastChecked: string;
  checkedVia: 'raw_json' | 'release' | 'contents_api' | 'tags_api' | 'local_api' | 'native_bridge' | 'jsdelivr' | 'mock';
  networkError?: boolean;
}

const STORAGE_KEY_UPDATE = 'raildraw_latest_update_info';
const STORAGE_KEY_LAST_CHECK = 'raildraw_update_last_check_time';
const STORAGE_KEY_DISMISSED_PROMPT = 'raildraw_dismissed_update_prompt';
const JSDELIVR_VERSION_JSON = `https://cdn.jsdelivr.net/gh/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}@main/version.json`;
const BACKGROUND_CHECK_TTL_MS = 15 * 60 * 1000; // 15 minutes
const DISMISS_SNOOZE_MS = 6 * 60 * 60 * 1000; // 6 hours
const STATS_CACHE_TTL_MS = 60 * 1000; // 60 seconds

export function dismissUpdatePrompt(version: string): void {
  try {
    const clean = (version || '').replace(/^v/i, '').trim();
    if (!clean) return;
    localStorage.setItem(
      STORAGE_KEY_DISMISSED_PROMPT,
      JSON.stringify({ version: clean, dismissedAt: Date.now() })
    );
  } catch {}
}

export function isUpdatePromptDismissed(version: string): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_DISMISSED_PROMPT);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { version?: string; dismissedAt?: number };
    const clean = (version || '').replace(/^v/i, '').trim();
    if (!clean || !parsed?.version) return false;
    if (compareSemver(clean, parsed.version) > 0) return false;
    if (parsed.version === clean && typeof parsed.dismissedAt === 'number') {
      return Date.now() - parsed.dismissedAt < DISMISS_SNOOZE_MS;
    }
    return false;
  } catch {
    return false;
  }
}

const getEffectiveInstalledVersion = (): string => getInstalledAppVersion(APP_VERSION);

const persistUpdateInfo = (info: UpdateInfo, now: string): void => {
  try {
    localStorage.setItem(STORAGE_KEY_UPDATE, JSON.stringify(info));
    localStorage.setItem(STORAGE_KEY_LAST_CHECK, now);
  } catch {}
};

const isNativeAndroidEnvironment = (): boolean =>
  typeof window !== 'undefined' &&
  (window.location.protocol === 'file:' ||
    window.location.hostname === 'appassets.androidplatform.net' ||
    Boolean((window as any).AndroidBridge?.isNativeAndroid?.()));

export function compareSemver(v1: string, v2: string): number {
  const clean1 = (v1 || '').trim().replace(/^v/i, '').split('-')[0].trim();
  const clean2 = (v2 || '').trim().replace(/^v/i, '').split('-')[0].trim();

  const parts1 = clean1.split('.').map((p) => parseInt(p, 10) || 0);
  const parts2 = clean2.split('.').map((p) => parseInt(p, 10) || 0);

  const length = Math.max(parts1.length, parts2.length);
  for (let i = 0; i < length; i++) {
    const num1 = parts1[i] ?? 0;
    const num2 = parts2[i] ?? 0;
    if (num1 > num2) return 1;
    if (num1 < num2) return -1;
  }
  return 0;
}

const normalizeApkUrl = (rawUrl: string | undefined, isNative: boolean): string => {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return GITHUB_RAW_APK_URL;
  if (trimmed.startsWith('https://')) return trimmed;
  if (trimmed.startsWith('/')) {
    if (!isNative && typeof window !== 'undefined' && window.location.origin.startsWith('http')) {
      return `${window.location.origin}${trimmed}`;
    }
    return GITHUB_RAW_APK_URL;
  }
  return GITHUB_RAW_APK_URL;
};

let inflightNativeCheck: Promise<UpdateInfo | null> | null = null;
let inflightFullCheck: Promise<UpdateInfo> | null = null;

const checkViaNativeAndroidBridge = (now: string, installedVersion: string): Promise<UpdateInfo | null> => {
  if (typeof window === 'undefined' || typeof window.AndroidBridge?.checkUpdatesNatively !== 'function') {
    return Promise.resolve(null);
  }
  if (inflightNativeCheck) {
    return inflightNativeCheck;
  }
  inflightNativeCheck = new Promise((resolve) => {
    let settled = false;
    const prevCallback = window.__onNativeUpdateCheckResult;
    const finish = (info: UpdateInfo | null) => {
      if (settled) return;
      settled = true;
      inflightNativeCheck = null;
      window.clearTimeout(timer);
      window.__onNativeUpdateCheckResult = prevCallback;
      resolve(info);
    };

    const timer = window.setTimeout(() => finish(null), 6500);

    window.__onNativeUpdateCheckResult = (versionJson: string, latestTag: string) => {
      try {
        let jsonData: any = null;
        if (versionJson && versionJson.trim().startsWith('{')) {
          jsonData = JSON.parse(versionJson);
        }
        const jsonVersion = (jsonData?.version || '').replace(/^v/i, '').trim();
        const tagVersion = (latestTag || '').replace(/^v/i, '').trim();

        if (!jsonVersion && !tagVersion) {
          finish(null);
          return;
        }

        const useTagOnly =
          Boolean(tagVersion) && (!jsonVersion || compareSemver(tagVersion, jsonVersion) > 0);
        const latestVersion = useTagOnly ? tagVersion : jsonVersion;
        const isNewer = compareSemver(latestVersion, installedVersion) > 0;

        const updateInfo: UpdateInfo = {
          currentVersion: installedVersion,
          latestVersion,
          releaseName: useTagOnly
            ? `RailDraw Signalling v${latestVersion}`
            : jsonData?.name || `RailDraw v${latestVersion}`,
          releaseNotes: useTagOnly
            ? `Latest RailDraw Signalling release (v${latestVersion}).`
            : jsonData?.releaseNotes || 'Latest improvements for RailDraw Signalling drafting.',
          publishedAt: (!useTagOnly && jsonData?.publishedAt) || now,
          htmlUrl: GITHUB_REPO_URL,
          apkDownloadUrl: useTagOnly
            ? GITHUB_RAW_APK_URL
            : normalizeApkUrl(jsonData?.apkUrl, true),
          isUpdateAvailable: isNewer,
          lastChecked: now,
          checkedVia: 'native_bridge',
        };

        persistUpdateInfo(updateInfo, now);
        finish(updateInfo);
      } catch {
        finish(null);
      }
    };

    try {
      window.AndroidBridge!.checkUpdatesNatively!();
    } catch {
      finish(null);
    }
  });
  return inflightNativeCheck;
};

const fetchWithTimeout = async (url: string, options: RequestInit = {}, timeoutMs: number = 4500) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { ...options, signal: controller.signal });
    clearTimeout(timer);
    return resp;
  } catch (e) {
    clearTimeout(timer);
    throw e;
  }
};

const buildVersionJsonUpdateInfo = (
  data: any,
  installedVersion: string,
  now: string,
  checkedVia: UpdateInfo['checkedVia'],
  isNative: boolean
): UpdateInfo | null => {
  const remoteVersion = String(data?.version || '').replace(/^v/i, '').trim();
  if (!remoteVersion) return null;
  return {
    currentVersion: installedVersion,
    latestVersion: remoteVersion,
    releaseName: data?.name || `RailDraw v${remoteVersion}`,
    releaseNotes: data?.releaseNotes || 'Latest improvements for RailDraw Signalling drafting.',
    publishedAt: data?.publishedAt || now,
    htmlUrl: GITHUB_REPO_URL,
    apkDownloadUrl: normalizeApkUrl(data?.apkUrl, isNative),
    isUpdateAvailable: compareSemver(remoteVersion, installedVersion) > 0,
    lastChecked: now,
    checkedVia,
  };
};

const pickBestUpdateInfo = (candidates: Array<UpdateInfo | null>): UpdateInfo | null => {
  let best: UpdateInfo | null = null;
  for (const cand of candidates) {
    if (!cand) continue;
    if (!best) {
      best = cand;
      continue;
    }
    const cmp = compareSemver(cand.latestVersion, best.latestVersion);
    if (cmp > 0 || (cmp === 0 && cand.checkedVia === 'raw_json')) {
      best = cand;
    }
  }
  return best;
};

const fetchRawVersionJson = async (
  installedVersion: string,
  now: string,
  isNative: boolean
): Promise<UpdateInfo | null> => {
  const rawUrl = `${GITHUB_RAW_VERSION_JSON}?_cb=${Date.now()}`;
  const rawResp = await fetchWithTimeout(rawUrl, { cache: 'no-store' }, 4500);
  if (!rawResp.ok) return null;
  const data = await rawResp.json();
  return buildVersionJsonUpdateInfo(data, installedVersion, now, 'raw_json', isNative);
};

const fetchJsDelivrVersionJson = async (
  installedVersion: string,
  now: string,
  isNative: boolean
): Promise<UpdateInfo | null> => {
  const cdnUrl = `${JSDELIVR_VERSION_JSON}?_cb=${Date.now()}`;
  const cdnResp = await fetchWithTimeout(cdnUrl, { cache: 'no-store' }, 4500);
  if (!cdnResp.ok) return null;
  const data = await cdnResp.json();
  return buildVersionJsonUpdateInfo(data, installedVersion, now, 'jsdelivr', isNative);
};

const fetchContentsApiUpdateInfo = async (
  installedVersion: string,
  now: string,
  isNative: boolean
): Promise<UpdateInfo | null> => {
  const contentsUrl = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/contents/version.json?_t=${Date.now()}`;
  const contentsResp = await fetchWithTimeout(
    contentsUrl,
    { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' },
    4500
  );
  if (!contentsResp.ok) return null;
  const resJson = await contentsResp.json();
  if (!resJson?.content) return null;
  const decoded = atob(String(resJson.content).replace(/\s/g, ''));
  const data = JSON.parse(decoded);
  return buildVersionJsonUpdateInfo(data, installedVersion, now, 'contents_api', isNative);
};

const fetchLatestReleaseApiUpdateInfo = async (
  installedVersion: string,
  now: string,
  force: boolean
): Promise<UpdateInfo | null> => {
  const response = await fetchWithTimeout(
    GITHUB_API_LATEST_RELEASE,
    {
      headers: { Accept: 'application/vnd.github+json' },
      cache: force ? 'no-cache' : 'default',
    },
    4500
  );
  if (!response.ok) return null;
  const data = await response.json();
  const tagName: string = data.tag_name || data.name || '';
  const cleanTag = tagName.replace(/^v/i, '').trim();
  if (!cleanTag) return null;

  let apkAssetUrl: string = GITHUB_RAW_APK_URL;
  if (Array.isArray(data.assets)) {
    const railDrawAsset =
      data.assets.find((a: any) => a.name?.toLowerCase() === 'raildraw.apk') ||
      data.assets.find((a: any) => a.name?.toLowerCase().endsWith('.apk'));
    if (railDrawAsset?.browser_download_url) {
      apkAssetUrl = railDrawAsset.browser_download_url;
    }
  }

  return {
    currentVersion: installedVersion,
    latestVersion: cleanTag,
    releaseName: data.name || `Release ${tagName}`,
    releaseNotes: data.body || 'New enhancements for RailDraw Signalling.',
    publishedAt: data.published_at || now,
    htmlUrl: data.html_url || GITHUB_REPO_URL,
    apkDownloadUrl: apkAssetUrl,
    isUpdateAvailable: compareSemver(cleanTag, installedVersion) > 0,
    lastChecked: now,
    checkedVia: 'release',
  };
};

const fetchTagsApiUpdateInfo = async (
  installedVersion: string,
  now: string
): Promise<UpdateInfo | null> => {
  const tagsUrl = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/tags?_t=${Date.now()}`;
  const tagsResp = await fetchWithTimeout(
    tagsUrl,
    { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' },
    4500
  );
  if (!tagsResp.ok) return null;
  const tags = await tagsResp.json();
  if (!Array.isArray(tags) || tags.length === 0) return null;
  let bestTag = '';
  for (const t of tags) {
    const cand = String(t?.name || '').replace(/^v/i, '').trim();
    if (cand && (!bestTag || compareSemver(cand, bestTag) > 0)) {
      bestTag = cand;
    }
  }
  if (!bestTag) return null;
  return {
    currentVersion: installedVersion,
    latestVersion: bestTag,
    releaseName: `RailDraw Signalling v${bestTag}`,
    releaseNotes: `Latest improvements and fixes in RailDraw Signalling v${bestTag}.`,
    publishedAt: now,
    htmlUrl: GITHUB_REPO_URL,
    apkDownloadUrl: GITHUB_RAW_APK_URL,
    isUpdateAvailable: compareSemver(bestTag, installedVersion) > 0,
    lastChecked: now,
    checkedVia: 'tags_api',
  };
};

const raceValidResults = (
  tasks: Array<Promise<UpdateInfo | null>>,
  graceAfterFirstMs: number = 150
): Promise<UpdateInfo | null> =>
  new Promise((resolve) => {
    const results: Array<UpdateInfo | null> = new Array(tasks.length).fill(null);
    let remaining = tasks.length;
    let settled = false;
    let graceTimer: number | null = null;

    const finish = () => {
      if (settled) return;
      settled = true;
      if (graceTimer !== null) window.clearTimeout(graceTimer);
      resolve(pickBestUpdateInfo(results));
    };

    if (tasks.length === 0) {
      resolve(null);
      return;
    }

    tasks.forEach((task, idx) => {
      task
        .then((res) => {
          results[idx] = res;
          if (res && graceTimer === null) {
            // Short grace window so a fast primary (e.g. raw.githubusercontent.com) can beat CDN cache
            graceTimer = window.setTimeout(finish, graceAfterFirstMs);
          }
        })
        .catch(() => {})
        .finally(() => {
          remaining -= 1;
          if (remaining <= 0) {
            finish();
          }
        });
    });
  });

export async function checkForGitHubUpdates(force: boolean = false): Promise<UpdateInfo> {
  const installedVersion = getEffectiveInstalledVersion();

  // Fast-path for background non-forced check when cached result is still fresh
  if (!force) {
    const cached = getCachedUpdateInfo();
    if (cached && !cached.networkError && cached.lastChecked) {
      const ageMs = Date.now() - Date.parse(cached.lastChecked);
      if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < BACKGROUND_CHECK_TTL_MS) {
        return cached;
      }
    }
  }

  if (inflightFullCheck) {
    return inflightFullCheck;
  }

  inflightFullCheck = (async () => {
    const now = new Date().toISOString();
    const isNativeAndroidEnv = isNativeAndroidEnvironment();

    // 0. Native Android shell check (zero CORS, parallel mirrors + releases/latest redirect)
    if (isNativeAndroidEnv) {
      const nativeInfo = await checkViaNativeAndroidBridge(now, installedVersion);
      if (nativeInfo) {
        return nativeInfo;
      }
    }

    // 1. Wave 1 (Parallel, zero API rate limit): raw.githubusercontent.com + jsDelivr CDN
    const wave1 = await raceValidResults(
      [
        fetchRawVersionJson(installedVersion, now, isNativeAndroidEnv),
        fetchJsDelivrVersionJson(installedVersion, now, isNativeAndroidEnv),
      ],
      180
    );
    if (wave1) {
      persistUpdateInfo(wave1, now);
      return wave1;
    }

    // 2. Wave 2 (Parallel GitHub API fallback only when both zero-limit mirrors failed)
    const wave2 = await raceValidResults(
      [
        fetchContentsApiUpdateInfo(installedVersion, now, isNativeAndroidEnv),
        fetchLatestReleaseApiUpdateInfo(installedVersion, now, force),
        fetchTagsApiUpdateInfo(installedVersion, now),
      ],
      200
    );
    if (wave2) {
      persistUpdateInfo(wave2, now);
      return wave2;
    }

    // 3. Local endpoint check ONLY when running outside native Android AND a newer version is served locally
    if (!isNativeAndroidEnv) {
      try {
        const localUrl = `/version.json?_t=${Date.now()}`;
        const localResp = await fetchWithTimeout(localUrl, { cache: 'no-cache' }, 2000);
        if (localResp.ok) {
          const data = await localResp.json();
          const localInfo = buildVersionJsonUpdateInfo(data, installedVersion, now, 'local_api', false);
          if (localInfo && localInfo.isUpdateAvailable) {
            localInfo.apkDownloadUrl = normalizeApkUrl(data.apkUrl || '/RailDraw.apk', false);
            return localInfo;
          }
        }
      } catch {}
    }

    // 4. Fallback when all remote checks failed (do NOT misreport as confirmed up-to-date)
    const fallbackInfo: UpdateInfo = {
      currentVersion: installedVersion,
      latestVersion: installedVersion,
      releaseName: `RailDraw Signalling v${installedVersion}`,
      releaseNotes: 'Unable to reach GitHub update servers right now. Check your internet connection and try again.',
      publishedAt: now,
      htmlUrl: GITHUB_REPO_URL,
      apkDownloadUrl: GITHUB_RAW_APK_URL,
      isUpdateAvailable: false,
      lastChecked: now,
      checkedVia: 'mock',
      networkError: true,
    };

    try {
      localStorage.setItem(STORAGE_KEY_LAST_CHECK, now);
    } catch {}

    return fallbackInfo;
  })();

  try {
    return await inflightFullCheck;
  } finally {
    inflightFullCheck = null;
  }
}

export function getCachedUpdateInfo(): UpdateInfo | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_UPDATE);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UpdateInfo;
    if (!parsed || !parsed.latestVersion) return null;
    const installedVersion = getEffectiveInstalledVersion();
    return {
      ...parsed,
      currentVersion: installedVersion,
      isUpdateAvailable: compareSemver(parsed.latestVersion, installedVersion) > 0,
    };
  } catch {
    return null;
  }
}

const toCorsRawApkUrl = (url: string): string => {
  const ghRawPrefix = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/raw/`;
  if (url.startsWith(ghRawPrefix)) {
    const rest = url.slice(ghRawPrefix.length);
    return `https://raw.githubusercontent.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/${rest}`;
  }
  return url;
};

const normalizeStage = (rawStage: string | undefined, error: boolean, done: boolean): UpdateInstallStage => {
  if (error) return 'error';
  if (rawStage === 'downloading' || rawStage === 'verifying' || rawStage === 'needs_permission' || rawStage === 'installing') {
    return rawStage;
  }
  return done ? 'installing' : 'downloading';
};

/**
 * Downloads and installs the update APK directly inside the app.
 * - On Android APK shell: streams APK in native Java background thread with live progress,
 *   verifies ZIP + publisher signature, and launches the Android PackageInstaller directly.
 * - On Web/PWA: streams APK via fetch with progress and triggers direct file save without opening external tabs.
 */
export async function downloadUpdateApk(
  apkUrl: string,
  onProgress?: (percent: number, statusText: string, stage?: UpdateInstallStage) => void
): Promise<{ ok: boolean; message: string; stage: UpdateInstallStage }> {
  const hasNativeUpdater =
    typeof window !== 'undefined' &&
    typeof window.AndroidBridge?.downloadAndInstallApk === 'function';
  const safeUrl = normalizeApkUrl(apkUrl, hasNativeUpdater);
  const targetFilename = 'RailDraw.apk';

  // 1. Native Android In-App OTA Updater (stays completely inside the app — never opens Chrome)
  if (hasNativeUpdater) {
    return new Promise((resolve) => {
      let settled = false;
      const prevHandler = window.__onUpdateDownloadProgress;

      const cleanup = () => {
        window.clearTimeout(timeoutId);
        if (window.__onUpdateDownloadProgress === progressHandler) {
          window.__onUpdateDownloadProgress = prevHandler;
        }
      };

      const finish = (ok: boolean, message: string, stage: UpdateInstallStage) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve({ ok, message, stage });
      };

      const timeoutId = window.setTimeout(() => {
        finish(false, 'Update timed out. Please check your connection and try again.', 'error');
      }, 180000);

      const progressHandler = (
        percent: number,
        status: string,
        done: boolean,
        error: boolean,
        rawStage?: string
      ) => {
        const pct = Math.max(0, Math.min(100, Number(percent) || 0));
        const stage = normalizeStage(rawStage, error, done);
        const msg = status || (error ? 'Update download failed.' : 'Updating...');
        onProgress?.(pct, msg, stage);

        if (stage === 'needs_permission') {
          // Resolve so UI can show permission guide & Install button; keep native pending file ready
          finish(true, msg, 'needs_permission');
          return;
        }
        if (done) {
          finish(!error, msg, stage);
        }
      };

      window.__onUpdateDownloadProgress = progressHandler;
      onProgress?.(2, 'Starting in-app update download...', 'downloading');

      try {
        const res = window.AndroidBridge!.downloadAndInstallApk!(safeUrl);
        if (res && res.startsWith('ERR:')) {
          const errMsg = res.slice(4) || 'Could not start update download.';
          onProgress?.(0, errMsg, 'error');
          finish(false, errMsg, 'error');
        }
      } catch (err: any) {
        const errMsg = err?.message || 'Could not start in-app update.';
        onProgress?.(0, errMsg, 'error');
        finish(false, errMsg, 'error');
      }
    });
  }

  // 2. Web / Browser mode: stream via CORS-enabled fetch for real in-page progress (no external Chrome tab)
  onProgress?.(4, 'Connecting to RailDraw update server...', 'downloading');
  const fetchUrl = toCorsRawApkUrl(safeUrl);
  try {
    const resp = await fetchWithTimeout(fetchUrl, { cache: 'no-store' }, 45000);
    if (!resp.ok) {
      throw new Error(`Server returned HTTP ${resp.status}`);
    }

    const contentLength = Number(resp.headers.get('Content-Length') || 0);
    let blob: Blob;

    if (resp.body && typeof resp.body.getReader === 'function') {
      const reader = resp.body.getReader();
      const chunks: Uint8Array[] = [];
      let received = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          received += value.length;
          const pct = contentLength > 0
            ? Math.min(99, Math.round((received * 100) / contentLength))
            : Math.min(95, 10 + Math.round(received / (150 * 1024)));
          const mbDone = (received / (1024 * 1024)).toFixed(2);
          const msg = contentLength > 0
            ? `Downloading update... ${pct}% (${mbDone} / ${(contentLength / (1024 * 1024)).toFixed(2)} MB)`
            : `Downloading update... ${mbDone} MB`;
          onProgress?.(pct, msg, 'downloading');
        }
      }

      blob = new Blob(chunks as BlobPart[], { type: 'application/vnd.android.package-archive' });
    } else {
      blob = await resp.blob();
    }

    if (blob.size < 64 * 1024) {
      throw new Error('Downloaded package is incomplete.');
    }

    onProgress?.(100, 'Saving verified RailDraw.apk...', 'downloaded');
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = targetFilename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);

    onProgress?.(100, 'RailDraw.apk downloaded! Open it on Android to install.', 'downloaded');
    return { ok: true, message: 'RailDraw.apk downloaded! Open it on Android to install.', stage: 'downloaded' };
  } catch (err: any) {
    // Fallback direct download without opening a new tab
    try {
      const link = document.createElement('a');
      link.href = safeUrl;
      link.download = targetFilename;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      onProgress?.(100, 'RailDraw.apk download started.', 'downloaded');
      return { ok: true, message: 'RailDraw.apk download started.', stage: 'downloaded' };
    } catch {
      const message = err?.message || 'Failed to download update APK.';
      onProgress?.(0, message, 'error');
      return { ok: false, message, stage: 'error' };
    }
  }
}

export interface ReleaseDownloadEntry {
  tag: string;
  name: string;
  publishedAt: string;
  downloads: number;
  assets: { name: string; downloads: number }[];
}

export interface DownloadStats {
  githubTotalDownloads: number;
  githubReleases: ReleaseDownloadEntry[];
  serverTotalDownloads: number;
  combinedTotalDownloads: number;
  fetchedAt: string;
  sourceError?: string;
}

let cachedDownloadStats: { stats: DownloadStats; fetchedAtMs: number } | null = null;

export async function fetchDownloadStats(forceRefresh: boolean = false): Promise<DownloadStats> {
  if (
    !forceRefresh &&
    cachedDownloadStats &&
    !cachedDownloadStats.stats.sourceError &&
    Date.now() - cachedDownloadStats.fetchedAtMs < STATS_CACHE_TTL_MS
  ) {
    return cachedDownloadStats.stats;
  }

  const fetchedAt = new Date().toISOString();
  let githubTotalDownloads = 0;
  const githubReleases: ReleaseDownloadEntry[] = [];
  let serverTotalDownloads = 0;
  let sourceError: string | undefined;

  // 1. Fetch GitHub Releases download counts directly (works offline from backend)
  try {
    const resp = await fetchWithTimeout(
      `${GITHUB_API_RELEASES}?per_page=20&_t=${Date.now()}`,
      {
        headers: { Accept: 'application/vnd.github+json' },
        cache: 'no-store',
      },
      5000
    );
    if (resp.ok) {
      const releases = await resp.json();
      if (Array.isArray(releases)) {
        for (const rel of releases) {
          const assets: { name: string; downloads: number }[] = [];
          let relTotal = 0;
          if (Array.isArray(rel.assets)) {
            for (const a of rel.assets) {
              if (typeof a?.name === 'string' && a.name.toLowerCase().endsWith('.apk')) {
                const cnt = Number(a.download_count) || 0;
                relTotal += cnt;
                assets.push({ name: a.name, downloads: cnt });
              }
            }
          }
          if (assets.length > 0) {
            githubTotalDownloads += relTotal;
            githubReleases.push({
              tag: rel.tag_name || '',
              name: rel.name || rel.tag_name || '',
              publishedAt: rel.published_at || '',
              downloads: relTotal,
              assets,
            });
          }
        }
      }
    } else {
      sourceError =
        resp.status === 403 || resp.status === 429
          ? `GitHub API rate limit reached (HTTP ${resp.status}). Please try again later.`
          : `GitHub API returned HTTP ${resp.status}`;
    }
  } catch {
    sourceError = 'Could not reach GitHub Releases API (check internet connection).';
  }

  // 2. Also check local/self-hosted FastAPI backend if running
  if (!isNativeAndroidEnvironment() && typeof window !== 'undefined') {
    try {
      const apiUrl = `${window.location.protocol}//${window.location.hostname}:8000/api/downloads/stats`;
      const res = await fetchWithTimeout(apiUrl, { cache: 'no-store' }, 1500);
      if (res.ok) {
        const data = await res.json();
        serverTotalDownloads = Number(data.serverTotalDownloads) || 0;
      }
    } catch {
      // Backend optional
    }
  }

  const stats: DownloadStats = {
    githubTotalDownloads,
    githubReleases,
    serverTotalDownloads,
    combinedTotalDownloads: githubTotalDownloads + serverTotalDownloads,
    fetchedAt,
    sourceError,
  };
  cachedDownloadStats = { stats, fetchedAtMs: Date.now() };
  return stats;
}
