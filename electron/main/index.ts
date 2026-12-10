/**
 * Electron main process entry.
 *
 * Security defaults (non-negotiable):
 *   - contextIsolation: true
 *   - nodeIntegration: false
 *   - sandbox: true
 *   - preload: a strictly-typed contextBridge surface (no raw fs/ipcRenderer)
 *
 * Dev loads the Next.js dev server (http://localhost:3000); production loads
 * the static export (file://.../out/index.html). The renderer code is shared
 * with the web preview — it detects `window.studio` and uses native operations
 * when available, falling back to browser APIs otherwise.
 */

import { app, BrowserWindow, shell, Menu, protocol, net } from "electron";
import * as path from "node:path";
import * as fs from "node:fs";
import { pathToFileURL } from "node:url";
import { registerIpcHandlers, resolveCompletedStemForPlayback, registerSmokeStemForAcceptance } from "./ipc";
import { cleanupOrphanedRecordings } from "./services/recording-staging";
import { cleanupInferenceScratch } from "./services/inference-outputs";
import { shutdownWorkerImmediately } from "./services/inference-worker";
import { parseNativeStemPlaybackPath } from "../shared/stem-input";
import { streamVerifiedStem } from "./services/stem-media";

export const isPackaged = app.isPackaged;
const debugEnabled = process.argv.includes("--vocalizer-debug");
const smokeMode = process.argv.includes("--vocalizer-smoke-test");

/** Opt-in diagnostics without weakening the secure renderer configuration. */
function debugLog(message: string): void {
  if (!debugEnabled) return;
  try {
    const logs = path.join(app.getPath("userData"), "logs");
    fs.mkdirSync(logs, { recursive: true });
    fs.appendFileSync(path.join(logs, "debug.log"), `[${new Date().toISOString()}] ${message}\n`, "utf8");
  } catch (error) {
    console.error("Cannot write debug log:", error);
  }
}


// Register the privileged `las://` scheme BEFORE app.ready so it supports
// fetch, streaming, and secure context (needed to serve the bundled renderer
// and its /_next/ assets without a dev server).
protocol.registerSchemesAsPrivileged([
  {
    scheme: "las",
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true },
  },
]);

let mainWindow: BrowserWindow | null = null;

/** Directory containing the bundled Next.js static export (the renderer). */
function rendererDir(): string {
  // In a packaged build, `out/` is at the asar root (electron-builder `files`).
  // In dev, it would be the project root `out/` (only present after a static export).
  return path.join(app.getAppPath(), "out");
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 720,
    minHeight: 480,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: "#0a0a0b",
    title: "Vocalizer",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, "../preload/index.js"),
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  // Block all new-window creation and force external links to the OS browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    // Never forward file:, javascript:, custom-protocol, or malformed URLs
    // to the operating system. Only user-clicked web links may leave the app.
    try {
      const target = new URL(url);
      if (target.protocol === "https:" || target.protocol === "http:") {
        void shell.openExternal(target.href);
      }
    } catch {
      // Invalid URLs are denied.
    }
    return { action: "deny" };
  });

  const window = mainWindow;
  let blockedNetworkRequests = 0;
  // Packaged renderer is local-only; dev retains its localhost tooling.
  // This governs Chromium requests, not arbitrary native subprocess traffic.
  if (isPackaged) {
    window.webContents.session.webRequest.onBeforeRequest({ urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*", "ftp://*/*"] }, (_details, callback) => {
      blockedNetworkRequests++;
      callback({ cancel: true });
    });
  }
  const isTrustedUrl = (value: string): boolean => {
    try {
      const url = new URL(value);
      return isPackaged ? url.protocol === "las:" && url.hostname === "renderer" : url.origin === "http://localhost:3000";
    } catch { return false; }
  };
  window.webContents.session.setPermissionCheckHandler((contents, permission, requestingOrigin, details) => {
    if (contents !== window.webContents || !isTrustedUrl(requestingOrigin) || details.isMainFrame === false) return false;
    return permission === "clipboard-sanitized-write" || (permission === "media" && details.mediaType === "audio");
  });
  window.webContents.session.setPermissionRequestHandler((contents, permission, callback, details) => {
    const trusted = contents === window.webContents && isTrustedUrl(details.requestingUrl) && details.isMainFrame === true;
    callback(trusted && (permission === "clipboard-sanitized-write" || (permission === "media" && "mediaTypes" in details && details.mediaTypes?.length === 1 && details.mediaTypes[0] === "audio")));
  });
  window.on("closed", () => {
    if (mainWindow === window) mainWindow = null;
  });

  mainWindow.on("ready-to-show", () => {
    if (!smokeMode) mainWindow?.show();
    debugLog("Main window ready-to-show");
    if (debugEnabled && !smokeMode) mainWindow?.webContents.openDevTools({ mode: "detach" });
  });
  mainWindow.webContents.on("did-fail-load", (_event, code, description, url) => {
    debugLog(`Renderer load failure: code=${code} url=${url} detail=${description}`);
    if (smokeMode && code !== -3) {
      console.error(`SMOKE_FAIL renderer load: ${description} (${code})`);
      app.exit(2);
    }
  });
  mainWindow.webContents.on("render-process-gone", (_event, details) => {
    debugLog(`Renderer process gone: reason=${details.reason} exit=${details.exitCode}`);
  });

  if (smokeMode) {
    // One-shot packaged-app acceptance probe, without user data or model weights.
    // CI must observe an actual Electron render + preload + native IPC result;
    // merely finding Vocalizer.exe is insufficient evidence of a working GUI.
    const failSafe = setTimeout(() => {
      console.error("SMOKE_FAIL: packaged application did not initialize in 60 seconds");
      shutdownWorkerImmediately();
      app.exit(3);
    }, 60_000);
    mainWindow.webContents.once("did-finish-load", () => {
      setTimeout(async () => {
        try {
          if (isPackaged) {
            const before = blockedNetworkRequests;
            const rejected = await window.webContents.session.fetch("http://127.0.0.1:9/vocalizer-offline-smoke").then(() => false, () => true);
            if (!rejected || blockedNetworkRequests <= before) throw new Error("Packaged Chromium network-denial policy was not exercised.");
            console.log("SMOKE_NETWORK_DENIED");
          }
          const fixture = process.env.VOCALIZER_SMOKE_AUDIO;
          const exportPath = process.env.VOCALIZER_SMOKE_EXPORT;
          const micFixture = process.env.VOCALIZER_SMOKE_RECORDING;
          const mixPath = process.env.VOCALIZER_SMOKE_MIX;
          if (!fixture || !exportPath || !micFixture || !mixPath) {
            throw new Error("Windows smoke fixture paths are not configured.");
          }
          // The microphone fixture is synthetic; passing it through the
          // renderer validates typed IPC byte transfer and the private staging
          // bridge without requiring a physical audio device on CI.
          const recordedBase64 = fs.readFileSync(micFixture).toString("base64");
          if (recordedBase64.length > 1_000_000) throw new Error("Smoke mic fixture is too large.");
          await registerSmokeStemForAcceptance(fixture);
          const result: {
            hasBridge: boolean; hasRenderer: boolean;
            hasFfmpeg: boolean; hasWorker: boolean; nativeAudioVerified: boolean;
            nativeMicrophoneMixVerified: boolean;
            protectedStemProbeVerified: boolean;
            nativeStemRangeVerified: boolean; nativeStemSeekVerified: boolean;
            nativeWaveformVerified: boolean;
          } = await mainWindow!.webContents.executeJavaScript(`(async () => {
            const bridge = window.studio;
            if (!bridge || bridge.isNative !== true) {
              return { hasBridge: false, hasRenderer: false, hasFfmpeg: false, hasWorker: false, nativeAudioVerified: false, nativeMicrophoneMixVerified: false, protectedStemProbeVerified: false };
            }
            const protectedStemProbeVerified =
              typeof bridge.probeInferenceStem === "function" &&
              await bridge.probeInferenceStem({jobId:"windows-smoke-unregistered",stem:"Vocals"})
                .then(() => false, () => true);
            // Exercise the actual packaged las:// handler from Chromium.
            // The source is a synthetic WAV registered privately by main.
            const mediaUrl = "las://renderer/__stem-audio/windows-smoke-media/Vocals";
            const smokeMeta = await bridge.probeInferenceStem({
              jobId: "windows-smoke-media", stem: "Vocals",
            });
            // Exercise the real FFmpeg streamed waveform worker through
            // the same restricted IPC channel used by an opened AI stem.
            const waveform = await bridge.generateInferenceWaveform({
              jobId: "windows-smoke-media", stem: "Vocals",
              requestId: "3f8d97b5-eae8-4fa2-aa5f-0b483fc09821",
            });
            // A second request must exercise integrity-checked disk cache,
            // not run another full FFmpeg scan of the same verified WAV.
            const repeatedWaveformPending = bridge.generateInferenceWaveform({
              jobId: "windows-smoke-media", stem: "Vocals",
              requestId: "df4b1dba-38c6-4e65-840d-f28db9a9251a",
            });
            // Send the old player's cleanup while the new IPC request may
            // still be pending. Only the old request ID is eligible to cancel.
            const staleCancel = await bridge.cancelInferenceWaveform({
              jobId: "windows-smoke-media", stem: "Vocals",
              requestId: "3f8d97b5-eae8-4fa2-aa5f-0b483fc09821",
            });
            const repeatedWaveform = await repeatedWaveformPending;
            const nativeWaveformVerified =
              typeof bridge.generateInferenceWaveform === "function" &&
              repeatedWaveform.cacheHit === true &&
              staleCancel.cancelled === false &&
              repeatedWaveform.levels.length === 3 &&
              repeatedWaveform.levels[0].buckets === waveform.levels[0].buckets &&
              repeatedWaveform.levels[0].minMax.some((value) => Math.abs(value) > 0.01) &&
              waveform.duration > 1.5 &&
              waveform.levels.length === 3 &&
              waveform.levels.map((x) => x.fps).join(",") === "40,10,2" &&
              waveform.levels.every((x) =>
                x.buckets > 0 && x.minMax.length === x.buckets * 2) &&
              waveform.levels[0].minMax.some((value) => Math.abs(value) > 0.01);
            const mediaResponse = await fetch(mediaUrl, {
              headers: { Range: "bytes=100-199" },
              cache: "no-store",
            });
            const mediaRange = new Uint8Array(await mediaResponse.arrayBuffer());
            const nativeStemRangeVerified =
              mediaResponse.status === 206 &&
              mediaResponse.headers.get("content-range") ===
                "bytes 100-199/" + smokeMeta.sizeBytes &&
              mediaRange.byteLength === 100 &&
              mediaResponse.headers.get("content-length") === "100";
            // Decode just enough to load metadata and seek. No autoplay or
            // microphone permissions are needed to check media navigation.
            const nativeStemSeekVerified = await new Promise((resolve) => {
              const player = new Audio();
              let settled = false;
              const finish = (passed) => {
                if (settled) return;
                settled = true;
                clearTimeout(timeout);
                player.pause();
                player.removeAttribute("src");
                player.load();
                resolve(passed);
              };
              const timeout = setTimeout(() => finish(false), 8000);
              player.addEventListener("loadedmetadata", () => {
                if (!Number.isFinite(player.duration) || player.duration < 1.5) {
                  finish(false);
                  return;
                }
                try { player.currentTime = 1; }
                catch { finish(false); }
              }, { once: true });
              player.addEventListener("seeked", () => {
                finish(Math.abs(player.currentTime - 1) < 0.25);
              }, { once: true });
              player.addEventListener("error", () => finish(false), { once: true });
              player.preload = "metadata";
              player.src = mediaUrl;
              player.load();
            });
            const system = await bridge.systemInfo();
            const inference = await bridge.inferenceStatus();
            const fixture = ${JSON.stringify(fixture)};
            const outputPath = ${JSON.stringify(exportPath)};
            const source = await bridge.probeMetadata({ path: fixture });
            const result = await bridge.runFfmpeg({
              kind: "trim", jobId: "windows-smoke-trim",
              inputPath: fixture, outputPath, outputFormat: "wav",
              startSec: 0, endSec: 0.7
            });
            const output = await bridge.probeMetadata({ path: result.outputPath });
            // Exercise the same IPC staged-audio path used by Karaoke rather
            // than passing a synthetic microphone recording as a raw path.
            const bytes = Uint8Array.from(atob(${JSON.stringify(recordedBase64)}), (char) => char.charCodeAt(0));
            const staged = await bridge.stageRecording({jobId: "windows-smoke-mix", format:"webm", bytes});
            const mixed = await bridge.runFfmpeg({
              kind: "mix", jobId: "windows-smoke-mix",
              instrumentalPath: fixture, vocalPath: "__recording__",
              vocalStartSec: 0.3, outputPath: ${JSON.stringify(mixPath)},
              outputFormat: "wav"
            });
            const mixMeta = await bridge.probeMetadata({path: mixed.outputPath});
            // Main already removed the private temp recording in its finally.
            const discarded = await bridge.discardRecording({jobId:"windows-smoke-mix"});
            return {
              hasBridge: true,
              hasRenderer: !!document.querySelector("main") && (document.body?.innerText?.length ?? 0) > 100,
              hasFfmpeg: system.ffmpegAvailable === true,
              hasWorker: inference.workerAvailable === true,
              nativeAudioVerified: source.duration > 1 &&
                result.verified === true && result.sizeBytes > 0 &&
                output.duration > 0.5 && output.duration < 1,
              protectedStemProbeVerified,
              nativeStemRangeVerified,
              nativeStemSeekVerified,
              nativeWaveformVerified,
              nativeMicrophoneMixVerified: staged.staged === true && mixed.verified === true &&
                mixed.sizeBytes > 0 && mixMeta.duration > 1.5 &&
                discarded.discarded === false
            };
          })()`, true);
          if (!result.hasBridge || !result.hasRenderer || !result.hasFfmpeg || !result.hasWorker ||
              !result.nativeAudioVerified || !result.nativeMicrophoneMixVerified ||
              !result.protectedStemProbeVerified || !result.nativeStemRangeVerified ||
              !result.nativeStemSeekVerified || !result.nativeWaveformVerified) {
            throw new Error("Packaged renderer, preload, FFmpeg or worker unavailable: " + JSON.stringify(result));
          }
          console.log("SMOKE_PASS " + JSON.stringify(result));
          clearTimeout(failSafe);
          shutdownWorkerImmediately();
          app.exit(0);
        } catch (error) {
          console.error("SMOKE_FAIL " + String(error));
          clearTimeout(failSafe);
          shutdownWorkerImmediately();
          app.exit(4);
        }
      }, 1800);
    });
  }

  if (isPackaged) {
    // Load the renderer through the privileged `las://` protocol so Next.js's
    // absolute /_next/... asset URLs resolve to bundled files (file:// would break).
    void mainWindow.loadURL("las://renderer/index.html").catch((error) => debugLog(`UI load rejected: ${String(error)}`));
  } else {
    void mainWindow.loadURL("http://localhost:3000");
    mainWindow.webContents.openDevTools({ mode: "detach" });
  }
}

// Single-instance lock — a second launch focuses the existing window.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    // Remove files from interrupted microphone recordings before accepting
    // any new IPC requests; never touch ordinary user audio.
    try { cleanupInferenceScratch(app.getPath("userData")); }
    catch (error) { console.error("Cannot clean up stale AI scratch:", error); }
    try { await cleanupOrphanedRecordings(app.getPath("userData")); }
    catch (error) { console.error("Cannot clean up stale recording data:", error); }
    debugLog(`Starting Vocalizer (packaged=${app.isPackaged}, resources=${process.resourcesPath})`);
    // Privileged custom protocol: serves bundled static assets under las://renderer/.
    // Next.js static export uses absolute /_next/... URLs; under file:// these
    // resolve to the filesystem root and 404. The las:// scheme maps every
    // request to a real file in the renderer directory, with traversal rejected.
    protocol.handle("las", async (request) => {
      let relativePath: string;
      try {
        const url = new URL(request.url);
        if (url.hostname !== "renderer" || url.username || url.password || url.port) {
          return new Response("Forbidden", { status: 403 });
        }
        relativePath = decodeURIComponent(url.pathname).replace(/^\/+/, "");
      } catch {
        return new Response("Bad request", { status: 400 });
      }
      // Separate, strictly allowlisted media namespace. Never resolve a
      // renderer-provided file path; the approved pathname lives in main IPC.
      if (relativePath.startsWith("__stem-audio/")) {
        const source = parseNativeStemPlaybackPath(relativePath);
        if (!source) return new Response("Not found", { status: 404 });
        const media = await resolveCompletedStemForPlayback(source.jobId, source.stem);
        if (!media) return new Response("Not found", { status: 404 });
        // Real 206 byte ranges; the file is streamed with backpressure and
        // released on cancellation. Never fetch entire audio into a Blob.
        return streamVerifiedStem(request, media);
      }
      // Check path components rather than a raw startsWith(base) prefix:
      // C:\\app\\out-evil is NOT inside C:\\app\\out.
      const segments = relativePath.split("/");
      if (!relativePath || relativePath.includes("\\") || relativePath.includes("\0") ||
          segments.some((part) => part === "." || part === "..")) {
        return new Response("Forbidden", { status: 403 });
      }
      const base = path.resolve(rendererDir());
      const resolved = path.resolve(base, relativePath);
      const rel = path.relative(base, resolved);
      if (rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel)) {
        return new Response("Forbidden", { status: 403 });
      }
      return net.fetch(pathToFileURL(resolved).href);
    });

    // Restrict Chromium permission grants to the trusted main frame. Audio capture
    // is needed for Recorder/Karaoke; camera, geolocation and other device grants are not.
    registerIpcHandlers(() => mainWindow);
    // A minimal, production-friendly menu (no devtools in packaged builds).
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        { role: "appMenu", submenu: [{ role: "about" }, { type: "separator" }, { role: "quit" }] },
        {
          label: "File",
          submenu: [isPackaged ? { role: "quit" } : { role: "close" }],
        },
        { role: "editMenu" },
        {
          label: "View",
          submenu: isPackaged ? [{ role: "reload" }] : [{ role: "reload" }, { role: "toggleDevTools" }],
        },
      ])
    );
    createWindow();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
// The application must terminate the worker before its event loop exits;
// asynchronous dynamic imports and delayed timeouts are not reliable here.
app.on("before-quit", () => shutdownWorkerImmediately());

// Harden navigation: only allow loads to the app's own origin (las://) or localhost dev.
app.on("web-contents-created", (_event, contents) => {
  contents.on("will-navigate", (event, url) => {
    let allowed = false;
    try {
      const target = new URL(url);
      allowed = isPackaged
        ? target.protocol === "las:" && target.hostname === "renderer"
        : target.origin === "http://localhost:3000";
    } catch {
      // A malformed navigation destination is never allowed.
    }
    if (!allowed) event.preventDefault();
  });
});
