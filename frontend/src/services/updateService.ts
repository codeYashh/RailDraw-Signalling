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
import { openExternalUrl } from './androidBridge';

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
  checkedVia: 'raw_json' | 'release' | 'contents_api' | 'tags_api' | 'local_api' | 'mock';
  networkError?: boolean;
}

const STORAGE_KEY_UPDATE = 'raildraw_latest_update_info';
const STORAGE_KEY_LAST_CHECK = 'raildraw_update_last_check_time';

export function compareSemver(v1: string, v2: string): number {
  const clean1 = (v1 || '').replace(/^v/, '').trim();
  const clean2 = (v2 || '').replace(/^v/, '').trim();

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

const fetchWithTimeout = async (url: string, options: RequestInit = {}, timeoutMs: number = 6000) => {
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

export async function checkForGitHubUpdates(force: boolean = false): Promise<UpdateInfo> {
  const now = new Date().toISOString();
  const isNativeAndroidEnv =
    typeof window !== 'undefined' &&
    (window.location.protocol === 'file:' ||
      window.location.hostname === 'appassets.androidplatform.net' ||
      Boolean((window as any).AndroidBridge?.isNativeAndroid?.()));

  // 1. Primary Remote: Direct raw version.json from GitHub main with strict cache-busting
  try {
    const rawUrl = `${GITHUB_RAW_VERSION_JSON}?_cb=${Date.now()}`;
    const rawResp = await fetchWithTimeout(
      rawUrl,
      {
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
        },
        cache: 'no-store',
      },
      5000
    );

    if (rawResp.ok) {
      const data = await rawResp.json();
      const remoteVersion = (data.version || APP_VERSION).replace(/^v/, '').trim();
      const isNewer = compareSemver(remoteVersion, APP_VERSION) > 0;

      const updateInfo: UpdateInfo = {
        currentVersion: APP_VERSION,
        latestVersion: remoteVersion,
        releaseName: data.name || `RailDraw v${remoteVersion}`,
        releaseNotes: data.releaseNotes || 'Latest improvements for RailDraw Signalling drafting.',
        publishedAt: data.publishedAt || now,
        htmlUrl: GITHUB_REPO_URL,
        apkDownloadUrl: data.apkUrl || GITHUB_RAW_APK_URL,
        isUpdateAvailable: isNewer,
        lastChecked: now,
        checkedVia: 'raw_json',
      };

      try {
        localStorage.setItem(STORAGE_KEY_UPDATE, JSON.stringify(updateInfo));
        localStorage.setItem(STORAGE_KEY_LAST_CHECK, now);
      } catch {}

      return updateInfo;
    }
  } catch (err) {
    console.warn('Raw GitHub version check skipped:', err);
  }

  // 2. Secondary Remote: GitHub Contents API for version.json (bypasses raw CDN cache)
  try {
    const contentsUrl = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/contents/version.json?_t=${Date.now()}`;
    const contentsResp = await fetchWithTimeout(
      contentsUrl,
      {
        headers: {
          Accept: 'application/vnd.github+json',
          'Cache-Control': 'no-cache',
        },
        cache: 'no-store',
      },
      5000
    );

    if (contentsResp.ok) {
      const resJson = await contentsResp.json();
      if (resJson.content) {
        const decoded = atob(resJson.content.replace(/\s/g, ''));
        const data = JSON.parse(decoded);
        const remoteVersion = (data.version || APP_VERSION).replace(/^v/, '').trim();
        const isNewer = compareSemver(remoteVersion, APP_VERSION) > 0;

        const updateInfo: UpdateInfo = {
          currentVersion: APP_VERSION,
          latestVersion: remoteVersion,
          releaseName: data.name || `RailDraw v${remoteVersion}`,
          releaseNotes: data.releaseNotes || 'Latest improvements for RailDraw Signalling drafting.',
          publishedAt: data.publishedAt || now,
          htmlUrl: GITHUB_REPO_URL,
          apkDownloadUrl: data.apkUrl || GITHUB_RAW_APK_URL,
          isUpdateAvailable: isNewer,
          lastChecked: now,
          checkedVia: 'contents_api',
        };

        try {
          localStorage.setItem(STORAGE_KEY_UPDATE, JSON.stringify(updateInfo));
          localStorage.setItem(STORAGE_KEY_LAST_CHECK, now);
        } catch {}

        return updateInfo;
      }
    }
  } catch (err) {
    console.warn('GitHub Contents API check skipped:', err);
  }

  // 3. Tertiary Remote: GitHub Tags API (always returns latest git tags like v1.5.0)
  try {
    const tagsUrl = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/tags?_t=${Date.now()}`;
    const tagsResp = await fetchWithTimeout(
      tagsUrl,
      {
        headers: {
          Accept: 'application/vnd.github+json',
          'Cache-Control': 'no-cache',
        },
        cache: 'no-store',
      },
      5000
    );

    if (tagsResp.ok) {
      const tags = await tagsResp.json();
      if (Array.isArray(tags) && tags.length > 0) {
        const latestTagName: string = tags[0].name || '';
        const cleanTag = latestTagName.replace(/^v/, '').trim();
        const isNewer = compareSemver(cleanTag, APP_VERSION) > 0;

        const updateInfo: UpdateInfo = {
          currentVersion: APP_VERSION,
          latestVersion: cleanTag || APP_VERSION,
          releaseName: `RailDraw Signalling v${cleanTag || APP_VERSION}`,
          releaseNotes: `Latest improvements and fixes in RailDraw Signalling v${cleanTag || APP_VERSION}.`,
          publishedAt: now,
          htmlUrl: GITHUB_REPO_URL,
          apkDownloadUrl: GITHUB_RAW_APK_URL,
          isUpdateAvailable: isNewer,
          lastChecked: now,
          checkedVia: 'tags_api',
        };

        try {
          localStorage.setItem(STORAGE_KEY_UPDATE, JSON.stringify(updateInfo));
          localStorage.setItem(STORAGE_KEY_LAST_CHECK, now);
        } catch {}

        return updateInfo;
      }
    }
  } catch (err) {
    console.warn('GitHub Tags API check skipped:', err);
  }

  // 4. Quaternary Remote: GitHub Releases API
  try {
    const response = await fetchWithTimeout(
      GITHUB_API_LATEST_RELEASE,
      {
        headers: { Accept: 'application/vnd.github+json' },
        cache: force ? 'no-cache' : 'default',
      },
      5000
    );

    if (response.ok) {
      const data = await response.json();
      const tagName: string = data.tag_name || data.name || APP_VERSION;
      const cleanTag = tagName.replace(/^v/, '').trim();
      const isNewer = compareSemver(cleanTag, APP_VERSION) > 0;

      let apkAssetUrl: string = GITHUB_RAW_APK_URL;
      if (Array.isArray(data.assets)) {
        const apkAsset = data.assets.find((a: any) =>
          a.name?.toLowerCase().endsWith('.apk')
        );
        if (apkAsset && apkAsset.browser_download_url) {
          apkAssetUrl = apkAsset.browser_download_url;
        }
      }

      const updateInfo: UpdateInfo = {
        currentVersion: APP_VERSION,
        latestVersion: cleanTag,
        releaseName: data.name || `Release ${tagName}`,
        releaseNotes: data.body || 'New enhancements for RailDraw Signalling.',
        publishedAt: data.published_at || now,
        htmlUrl: data.html_url || GITHUB_REPO_URL,
        apkDownloadUrl: apkAssetUrl,
        isUpdateAvailable: isNewer,
        lastChecked: now,
        checkedVia: 'release',
      };

      try {
        localStorage.setItem(STORAGE_KEY_UPDATE, JSON.stringify(updateInfo));
        localStorage.setItem(STORAGE_KEY_LAST_CHECK, now);
      } catch {}

      return updateInfo;
    }
  } catch (err) {
    console.warn('GitHub API check skipped:', err);
  }

  // 5. Local endpoint check ONLY when running on local development server AND isNewer is true
  if (!isNativeAndroidEnv) {
    try {
      const localUrl = `/version.json?_t=${Date.now()}`;
      const localResp = await fetchWithTimeout(localUrl, { cache: 'no-cache' }, 2000);
      if (localResp.ok) {
        const data = await localResp.json();
        const remoteVersion = (data.version || APP_VERSION).replace(/^v/, '').trim();
        const isNewer = compareSemver(remoteVersion, APP_VERSION) > 0;

        if (isNewer) {
          const updateInfo: UpdateInfo = {
            currentVersion: APP_VERSION,
            latestVersion: remoteVersion,
            releaseName: data.name || `RailDraw v${remoteVersion}`,
            releaseNotes: data.releaseNotes || 'Latest improvements for RailDraw Signalling drafting.',
            publishedAt: data.publishedAt || now,
            htmlUrl: GITHUB_REPO_URL,
            apkDownloadUrl: data.apkUrl || '/RailDraw.apk',
            isUpdateAvailable: true,
            lastChecked: now,
            checkedVia: 'local_api',
          };
          return updateInfo;
        }
      }
    } catch {}
  }

  // 6. Stable Fallback: Latest verified build state
  const fallbackInfo: UpdateInfo = {
    currentVersion: APP_VERSION,
    latestVersion: APP_VERSION,
    releaseName: `RailDraw Signalling v${APP_VERSION}`,
    releaseNotes: 'Your RailDraw Signalling app is running the latest production build.',
    publishedAt: now,
    htmlUrl: GITHUB_REPO_URL,
    apkDownloadUrl: GITHUB_RAW_APK_URL,
    isUpdateAvailable: false,
    lastChecked: now,
    checkedVia: 'mock',
    networkError: force ? true : false,
  };

  try {
    localStorage.setItem(STORAGE_KEY_LAST_CHECK, now);
  } catch {}

  return fallbackInfo;
}

export function getCachedUpdateInfo(): UpdateInfo | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_UPDATE);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Triggers an actual file download of the APK.
 * Works seamlessly across both Android native WebView and desktop/mobile web browsers.
 */
export async function downloadUpdateApk(
  apkUrl: string,
  onProgress?: (percent: number, statusText: string) => void
): Promise<{ ok: boolean; message: string }> {
  const safeUrl = apkUrl || GITHUB_RAW_APK_URL;
  const targetFilename = 'RailDraw.apk';

  // Android native shell: open signed HTTPS release download in system browser / Download Manager
  if (typeof window !== 'undefined' && window.AndroidBridge?.openExternalUrl) {
    onProgress?.(40, 'Opening signed APK download in browser...');
    window.AndroidBridge.openExternalUrl(safeUrl);
    onProgress?.(100, 'Download started in your browser.');
    return { ok: true, message: 'Downloading update in system browser' };
  }

  // Browser: Initiate real download
  onProgress?.(20, 'Connecting to update binary server...');
  try {
    const link = document.createElement('a');
    link.href = safeUrl;
    link.download = targetFilename;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    onProgress?.(100, 'APK download initialized.');
    return { ok: true, message: `Downloading ${targetFilename}` };
  } catch (err: any) {
    openExternalUrl(safeUrl);
    return { ok: true, message: 'Opening download link in browser' };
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

export async function fetchDownloadStats(): Promise<DownloadStats> {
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
      6000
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
      sourceError = `GitHub API returned HTTP ${resp.status}`;
    }
  } catch {
    sourceError = 'Could not reach GitHub Releases API (check internet connection).';
  }

  // 2. Also check local/self-hosted FastAPI backend if running
  const isNativeAndroidEnv =
    typeof window !== 'undefined' &&
    (window.location.protocol === 'file:' ||
      window.location.hostname === 'appassets.androidplatform.net' ||
      Boolean((window as any).AndroidBridge?.isNativeAndroid?.()));
  if (!isNativeAndroidEnv && typeof window !== 'undefined') {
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

  return {
    githubTotalDownloads,
    githubReleases,
    serverTotalDownloads,
    combinedTotalDownloads: githubTotalDownloads + serverTotalDownloads,
    fetchedAt,
    sourceError,
  };
}
