/* Runs before any page script, in an isolated world (contextIsolation + sandbox). It hands
   the page window.OAT_SHELL, which StoreKit.astro turns into window.OAT_PLATFORM:

     { store, shell: "electron", channel, version, bridge: { <method>(...) -> Promise } }

   Only on our own origin: a page from anywhere else (it can't normally get here: main.js
   opens other origins in the system browser) gets nothing. The bridge carries only the
   methods this build's store adapter really has, each one an IPC call that main.js checks
   again on its side. */
"use strict";
const { contextBridge, ipcRenderer } = require("electron");

let cfg = null;
try { cfg = ipcRenderer.sendSync("oat:config"); } catch { cfg = null; }

if (cfg && location.origin === cfg.origin) {
  const bridge = {};
  for (const name of cfg.bridge || []) bridge[name] = (...args) => ipcRenderer.invoke("oat:bridge", name, args);
  contextBridge.exposeInMainWorld("OAT_SHELL", {
    store: cfg.store,
    shell: "electron",
    channel: cfg.channel,
    version: cfg.version,
    bridge,
  });
}
