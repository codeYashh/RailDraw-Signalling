import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');

// Strip TypeScript types from real frontend update modules into a temporary ESM directory for testing
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'raildraw-update-test-'));

function compileTsToTemp(relSrcPath) {
  const srcAbs = path.join(ROOT, 'frontend', 'src', relSrcPath);
  const srcText = fs.readFileSync(srcAbs, 'utf8');
  const jsText = stripTypeScriptTypes(srcText, { mode: 'strip' });
  // Rewrite extensionless relative imports to .mjs
  const fixedJs = jsText.replace(
    /from\s+['"](\.\.?\/[^'"]+)['"]/g,
    (_, spec) => `from '${spec.endsWith('.js') || spec.endsWith('.mjs') ? spec : `${spec}.mjs`}'`
  );
  const outAbs = path.join(tmpDir, relSrcPath.replace(/\.ts$/, '.mjs'));
  fs.mkdirSync(path.dirname(outAbs), { recursive: true });
  fs.writeFileSync(outAbs, fixedJs, 'utf8');
  return outAbs;
}

compileTsToTemp('constants/version.ts');
compileTsToTemp('services/androidBridge.ts');
const updateServicePath = compileTsToTemp('services/updateService.ts');

// Minimal browser globals for tests
function createStorageMock() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
}

globalThis.localStorage = createStorageMock();
globalThis.window = {
  location: { protocol: 'https:', hostname: 'raildraw.local', origin: 'https://raildraw.local' },
  setTimeout: globalThis.setTimeout.bind(globalThis),
  clearTimeout: globalThis.clearTimeout.bind(globalThis),
};
if (!globalThis.document) {
  globalThis.document = {
    body: { appendChild() {}, removeChild() {} },
    createElement: () => ({ style: {}, click() {} }),
  };
}

const updateService = await import(pathToFileURL(updateServicePath).href);
const versionMod = await import(pathToFileURL(path.join(tmpDir, 'constants/version.mjs')).href);

test.after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function resetEnv() {
  globalThis.localStorage.clear();
  delete globalThis.window.AndroidBridge;
  delete globalThis.window.__onNativeUpdateCheckResult;
  delete globalThis.window.__onUpdateDownloadProgress;
  globalThis.window.location = {
    protocol: 'https:',
    hostname: 'raildraw.local',
    origin: 'https://raildraw.local',
  };
}

test('compareSemver handles prefixes, prereleases, and multi-digit segments', () => {
  assert.equal(updateService.compareSemver('1.8.3', '1.8.2'), 1);
  assert.equal(updateService.compareSemver('v1.10.0', '1.8.3'), 1);
  assert.equal(updateService.compareSemver('v1.8.3', '1.8.3'), 0);
  assert.equal(updateService.compareSemver('1.8.3-beta', '1.8.3'), 0);
  assert.equal(updateService.compareSemver('1.8.2', '1.8.3'), -1);
});

test('getCachedUpdateInfo invalidates stale isUpdateAvailable after app upgrade', () => {
  resetEnv();
  globalThis.localStorage.setItem(
    'raildraw_latest_update_info',
    JSON.stringify({
      currentVersion: '1.8.2',
      latestVersion: versionMod.APP_VERSION,
      releaseName: `RailDraw v${versionMod.APP_VERSION}`,
      releaseNotes: 'Upgraded',
      publishedAt: '2026-12-03T07:15:00Z',
      htmlUrl: versionMod.GITHUB_REPO_URL,
      apkDownloadUrl: versionMod.GITHUB_RAW_APK_URL,
      isUpdateAvailable: true,
      lastChecked: new Date().toISOString(),
      checkedVia: 'native_bridge',
    })
  );

  const cached = updateService.getCachedUpdateInfo();
  assert.ok(cached);
  assert.equal(cached.currentVersion, versionMod.APP_VERSION);
  assert.equal(cached.isUpdateAvailable, false);
});

test('checkForGitHubUpdates races Wave 1 mirrors in parallel and picks highest version', async () => {
  resetEnv();
  const realFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.includes('raw.githubusercontent.com')) {
      // Simulate raw having newer version 1.9.0 slightly slower (30ms) than jsDelivr (5ms)
      await new Promise((r) => setTimeout(r, 30));
      return new Response(
        JSON.stringify({
          version: '1.9.0',
          name: 'RailDraw v1.9.0',
          releaseNotes: 'Fresh release',
          apkUrl: versionMod.GITHUB_RAW_APK_URL,
        }),
        { status: 200 }
      );
    }
    if (u.includes('cdn.jsdelivr.net')) {
      await new Promise((r) => setTimeout(r, 5));
      return new Response(
        JSON.stringify({
          version: versionMod.APP_VERSION,
          name: `RailDraw v${versionMod.APP_VERSION}`,
          releaseNotes: 'CDN cached',
          apkUrl: versionMod.GITHUB_RAW_APK_URL,
        }),
        { status: 200 }
      );
    }
    throw new Error(`Unexpected fallback URL ${u}`);
  };

  try {
    const info = await updateService.checkForGitHubUpdates(true);
    assert.equal(info.latestVersion, '1.9.0');
    assert.equal(info.isUpdateAvailable, true);
    assert.equal(info.checkedVia, 'raw_json');
    assert.equal(calls.length, 2, 'Should fire only raw + jsDelivr without hitting rate-limited GitHub API');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('checkForGitHubUpdates falls back quickly to jsDelivr when raw.githubusercontent.com is blocked', async () => {
  resetEnv();
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('raw.githubusercontent.com')) {
      throw new Error('Blocked by ISP');
    }
    if (u.includes('cdn.jsdelivr.net')) {
      return new Response(
        JSON.stringify({
          version: '2.0.0',
          name: 'RailDraw v2.0.0',
          releaseNotes: 'Via jsDelivr',
          apkUrl: versionMod.GITHUB_RAW_APK_URL,
        }),
        { status: 200 }
      );
    }
    throw new Error(`Unexpected URL ${u}`);
  };

  try {
    const t0 = Date.now();
    const info = await updateService.checkForGitHubUpdates(true);
    const elapsed = Date.now() - t0;
    assert.equal(info.latestVersion, '2.0.0');
    assert.equal(info.isUpdateAvailable, true);
    assert.equal(info.checkedVia, 'jsdelivr');
    assert.ok(elapsed < 1000, `Expected fast fallback, took ${elapsed}ms`);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('checkForGitHubUpdates uses native bridge, respects getInstalledAppVersion, and coalesces concurrent calls', async () => {
  resetEnv();
  globalThis.window.location.hostname = 'appassets.androidplatform.net';
  let nativeCalls = 0;
  globalThis.window.AndroidBridge = {
    isNativeAndroid: () => true,
    getInstalledAppVersion: () => '1.8.2',
    checkUpdatesNatively: () => {
      nativeCalls += 1;
      setTimeout(() => {
        globalThis.window.__onNativeUpdateCheckResult?.(
          JSON.stringify({
            version: '1.8.3',
            name: 'RailDraw Signalling v1.8.3',
            releaseNotes: 'True in-app OTA',
            apkUrl: versionMod.GITHUB_RAW_APK_URL,
          }),
          'v1.8.2'
        );
      }, 20);
    },
  };

  const [a, b] = await Promise.all([
    updateService.checkForGitHubUpdates(true),
    updateService.checkForGitHubUpdates(true),
  ]);

  assert.equal(nativeCalls, 1, 'Concurrent checks must coalesce into one native call');
  assert.equal(a.currentVersion, '1.8.2');
  assert.equal(a.latestVersion, '1.8.3');
  assert.equal(a.isUpdateAvailable, true);
  assert.equal(a.checkedVia, 'native_bridge');
  assert.deepEqual(a, b);
});

test('checkForGitHubUpdates uses 15-min TTL cache for non-forced checks and bypasses on force=true', async () => {
  resetEnv();
  const realFetch = globalThis.fetch;
  let fetchCount = 0;
  globalThis.fetch = async (url) => {
    fetchCount += 1;
    return new Response(
      JSON.stringify({
        version: versionMod.APP_VERSION,
        name: `RailDraw v${versionMod.APP_VERSION}`,
        releaseNotes: 'Up to date',
        apkUrl: versionMod.GITHUB_RAW_APK_URL,
      }),
      { status: 200 }
    );
  };

  try {
    await updateService.checkForGitHubUpdates(true);
    const afterFirst = fetchCount;
    assert.ok(afterFirst >= 1);

    const cachedRes = await updateService.checkForGitHubUpdates(false);
    assert.equal(fetchCount, afterFirst, 'Non-forced check within TTL should not hit network');
    assert.equal(cachedRes.isUpdateAvailable, false);

    await updateService.checkForGitHubUpdates(true);
    assert.ok(fetchCount > afterFirst, 'Forced check must hit network');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('checkForGitHubUpdates reports networkError=true when all sources fail', async () => {
  resetEnv();
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error('Offline');
  };

  try {
    const info = await updateService.checkForGitHubUpdates(true);
    assert.equal(info.networkError, true);
    assert.equal(info.checkedVia, 'mock');
    assert.equal(info.isUpdateAvailable, false);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('downloadUpdateApk runs strictly in-app via AndroidBridge without calling openExternalUrl', async () => {
  resetEnv();
  let externalOpened = false;
  const stages = [];
  globalThis.window.AndroidBridge = {
    openExternalUrl: () => {
      externalOpened = true;
    },
    downloadAndInstallApk: (url) => {
      assert.equal(url, versionMod.GITHUB_RAW_APK_URL);
      setTimeout(() => globalThis.window.__onUpdateDownloadProgress?.(35, 'Downloading 35%', false, false, 'downloading'), 5);
      setTimeout(() => globalThis.window.__onUpdateDownloadProgress?.(100, 'Verifying signature...', false, false, 'verifying'), 10);
      setTimeout(() => globalThis.window.__onUpdateDownloadProgress?.(100, 'Installer opened!', true, false, 'installing'), 15);
      return 'OK:STARTED';
    },
  };

  const res = await updateService.downloadUpdateApk(versionMod.GITHUB_RAW_APK_URL, (pct, status, stage) => {
    stages.push({ pct, status, stage });
  });

  assert.equal(externalOpened, false, 'Must never open Chrome / external browser');
  assert.equal(res.ok, true);
  assert.equal(res.stage, 'installing');
  assert.ok(stages.some((s) => s.stage === 'downloading'));
  assert.ok(stages.some((s) => s.stage === 'verifying'));
  assert.ok(stages.some((s) => s.stage === 'installing'));
});

test('LIVE integration: checkForGitHubUpdates reaches real GitHub mirrors quickly', async () => {
  resetEnv();
  const t0 = Date.now();
  const info = await updateService.checkForGitHubUpdates(true);
  const elapsed = Date.now() - t0;

  assert.equal(info.networkError, undefined, `Expected live check without networkError, got: ${JSON.stringify(info)}`);
  assert.ok(info.latestVersion.length > 0);
  assert.ok(info.apkDownloadUrl.startsWith('https://'));
  assert.ok(['raw_json', 'jsdelivr', 'contents_api', 'release', 'tags_api'].includes(info.checkedVia));
  console.log(`Live check succeeded via ${info.checkedVia} in ${elapsed}ms -> latest v${info.latestVersion}`);
});
