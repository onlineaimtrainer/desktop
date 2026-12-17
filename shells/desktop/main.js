/* Online Aim Trainer, desktop (docs/stores.md). One binary for every desktop store: the
   packaged store.json (scripts/bundle.mjs, from src/data/stores.js) says which store this
   build is for, and the page finds out through preload.js -> window.OAT_SHELL ->
   StoreKit.astro -> window.OAT_PLATFORM.

   What it does:
   - serves the bundled game AS https://onlineaimtrainer.com (serve.js), so the page runs
     exactly as on the web, and loads every other page and API live;
   - keeps the window on our origin: any other link opens in the system browser;
   - grants the page pointer lock and fullscreen, and nothing else;
   - runs the store's adapter (adapters/) behind a checked IPC bridge.

   Frame pacing is left as Chromium's (vsync on), the same as the browser, because the game
   measures the panel's refresh rate from requestAnimationFrame (the pre-run frame check,
   fps_ratio). --oat-uncapped turns the cap off for measuring the gain; don't ship it on
   until the telemetry says it helps (docs/stores.md "Verify before building").

   Flags (dev and evals):
     --oat-store=<key>      override store.json's store
     --oat-channel=staging  serve as staging.onlineaimtrainer.com
     --oat-test             evals/shells: no visible window, no dock icon, muted, and
     --oat-net=<origin>     every non-bundle request goes to the eval server; all other
                            hosts are refused (serve.js)
     --oat-uncapped         frame-rate limit and vsync off (measurement only) */
"use strict";
const { app, BrowserWindow, Menu, session, ipcMain, shell } = require("electron");
const path = require("path");
const fs = require("fs");
const { install, loadBundle } = require("./serve");
const adapters = require("./adapters");

const arg = (name) => { const a = process.argv.find((x) => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : null; };
const flag = (name) => process.argv.includes(`--${name}`);

const RES = app.isPackaged ? process.resourcesPath : path.join(__dirname, "build");
const packaged = (() => { try { return JSON.parse(fs.readFileSync(path.join(RES, "store.json"), "utf8")); } catch { return {}; } })();
const STORE = arg("oat-store") || packaged.store || "itch";
const CHANNEL = (arg("oat-channel") || packaged.channel) === "staging" ? "staging" : "prod";
const ORIGIN = CHANNEL === "staging" ? "https://staging.onlineaimtrainer.com" : "https://onlineaimtrainer.com";
const TEST = flag("oat-test");
const NET = TEST ? arg("oat-net") : null;
const cfg = { ...(packaged.stores && packaged.stores[STORE] ? packaged.stores[STORE] : {}), store: STORE, channel: CHANNEL, origin: ORIGIN, test: TEST, resDir: RES };
// where every request went (evals/shells asserts that nothing reached the real network)
const stats = { bundle: 0, "eval-net": 0, net: 0, blocked: [], netUrls: [] };
const log = (TEST || process.env.OAT_SHELL_LOG) ? (kind, what) => {
  stats[kind] = (stats[kind] || 0) + (kind === "blocked" ? 0 : 1);
  if (kind === "blocked" && !stats.blocked.includes(what)) stats.blocked.push(what);
  if (kind === "net" && stats.netUrls.length < 20) stats.netUrls.push(what);
  if (process.env.OAT_SHELL_LOG) console.log("[oat-shell]", kind, what);
} : null;

if (flag("oat-uncapped")) {
  app.commandLine.appendSwitch("disable-frame-rate-limit");
  app.commandLine.appendSwitch("disable-gpu-vsync");
}
if (TEST) {
  // the same switches the CDP evals launch Chrome with (evals/lib/browser.mjs)
  for (const sw of ["mute-audio", "disable-background-timer-throttling", "disable-renderer-backgrounding", "disable-backgrounding-occluded-windows"]) app.commandLine.appendSwitch(sw);
}

// Steam: relaunch through Steam when started outside it, and enable the overlay (before ready)
if (STORE === "steam" && !TEST) {
  const r = require("./adapters/steam").beforeReady(cfg);
  if (r.relaunched) { app.exit(0); }
}

if (!TEST && !app.requestSingleInstanceLock()) app.exit(0);

const bundle = loadBundle(path.join(RES, "game"));
const adapter = adapters.load(cfg);
const bridgeNames = adapters.BRIDGE.filter((n) => typeof adapter[n] === "function");

const ours = (url) => { try { return new URL(url).origin === ORIGIN; } catch { return false; } };
const fromUs = (e) => !!(e && e.senderFrame && ours(e.senderFrame.url));

ipcMain.on("oat:config", (e) => {
  // the preload asks while its document loads; only our origin gets the bridge
  e.returnValue = fromUs(e)
    ? { origin: ORIGIN, store: STORE, channel: CHANNEL, version: app.getVersion(), bridge: bridgeNames }
    : null;
});
ipcMain.handle("oat:bridge", async (e, name, args) => {
  if (!fromUs(e)) throw new Error("not allowed");
  if (!bridgeNames.includes(name)) throw new Error("no such method");
  return adapter[name](...(Array.isArray(args) ? args : []));
});

const ALLOWED_PERMISSIONS = new Set(["pointerLock", "fullscreen", "clipboard-sanitized-write"]);
const prepared = new WeakSet();
function prepare(ses) {
  if (prepared.has(ses)) return ses;
  prepared.add(ses);
  install(ses, { origin: ORIGIN, bundle, netOrigin: NET, test: TEST, log });
  ses.setPermissionRequestHandler((wc, perm, cb, details) => cb(ALLOWED_PERMISSIONS.has(perm) && ours(details.requestingUrl || wc.getURL())));
  ses.setPermissionCheckHandler((wc, perm, origin) => ALLOWED_PERMISSIONS.has(perm) && ours(origin));
  return ses;
}

function openWindow({ partition = null } = {}) {
  const ses = prepare(partition ? session.fromPartition(partition) : session.defaultSession);
  const win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 800, minHeight: 500,
    title: "Online Aim Trainer",
    backgroundColor: "#0e121a",
    autoHideMenuBar: true,
    show: !TEST,
    paintWhenInitiallyHidden: true,
    webPreferences: {
      session: ses,
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      // evals run hidden windows, which must keep drawing; a player's window throttles in
      // the background exactly as a browser tab does (the game pauses on blur either way)
      backgroundThrottling: !TEST,
    },
  });
  if (TEST) {
    /* An eval window must count as visible (a hidden one is a hidden tab: the game pauses,
       and it draws ~35 frames a second), yet never appear on the developer's screen or take
       their clicks: shown without focus, fully transparent, click-through, off the taskbar. */
    win.webContents.setAudioMuted(true);
    win.setOpacity(0);
    win.setIgnoreMouseEvents(true);
    win.setSkipTaskbar(true);
    win.showInactive();
  }
  return win;
}

// Every web contents stays on our origin; anything else goes to the system browser.
app.on("web-contents-created", (_, wc) => {
  wc.setWindowOpenHandler(({ url }) => {
    if (!ours(url) && /^https:\/\//.test(url) && !TEST) shell.openExternal(url);
    return { action: "deny" };
  });
  wc.on("will-navigate", (e, url) => {
    if (ours(url) || url === "about:blank") return;
    e.preventDefault();
    if (/^https:\/\//.test(url) && !TEST) shell.openExternal(url);
  });
});

function menu() {
  if (process.platform !== "darwin") { Menu.setApplicationMenu(null); return; }
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }, { role: "windowMenu" }]));
}

app.whenReady().then(() => {
  if (TEST) {
    if (app.dock) app.dock.hide();
    // evals/shells opens isolated players (a fresh storage partition each) through this
    global.__oat = {
      origin: ORIGIN,
      bundle: { sha: bundle.sha, build: bundle.build, files: bundle.files.size },
      stats,
      newWindow(partition) { const w = openWindow({ partition }); w.loadURL("about:blank"); return w.id; },
    };
    return;
  }
  menu();
  if (STORE === "direct") autoUpdate();
  const win = openWindow();
  // "?shell=1": the trainer itself, never the signed-in redirect to the profile page
  win.loadURL(ORIGIN + "/?shell=1");
  app.on("second-instance", () => { if (win.isMinimized()) win.restore(); win.focus(); });
});

app.on("window-all-closed", () => { if (!TEST) app.quit(); });
app.on("before-quit", () => { if (typeof adapter.closePresence === "function") adapter.closePresence(); });

/* The Windows app from our site (store "direct") updates itself from our own feed
   (worker/downloads.js, R2 dl/<channel>/latest.yml). It downloads in the background and
   installs when the player quits, never mid-run. Other stores update through the store. */
function autoUpdate() {
  let au;
  try { au = require("electron-updater").autoUpdater; } catch { return; }
  au.setFeedURL({ provider: "generic", url: "https://onlineaimtrainer.com/dl/" + CHANNEL + "/" });
  au.autoDownload = true;
  au.autoInstallOnAppQuit = true;
  au.on("error", () => {});
  const check = () => au.checkForUpdates().catch(() => {});
  check();
  setInterval(check, 6 * 60 * 60 * 1000);
}
