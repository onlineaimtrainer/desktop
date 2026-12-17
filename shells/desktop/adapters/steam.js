/* Steam (steamworks.js). Off unless the build carries a Steam app id (store.json, from
   src/data/stores.js) and Steam is running: then every method below is simply absent and
   the game behaves as on the web.

   - signIn / proof: a web API ticket for the identity in src/data/stores.js; the Worker
     asks Steam who it belongs to (worker/stores/steam.js). Never a steamid on our word.
   - buyPro: opens the Pro DLC in the Steam overlay's store and resolves once Steam reports
     the DLC installed (the purchase landed), or { purchased:false } after 15 minutes. The
     Worker then confirms ownership with Steam and grants; the client never grants.
   - achievement / presence: only things the player earned (docs/stores.md rule 5).

   The overlay needs steamworks.js's Electron switches (in-process GPU, no direct
   composition), so it costs frame time: perf telemetry splits by `shell` to measure it. */
"use strict";

let sw = null;
try { sw = require("steamworks.js"); } catch { sw = null; }

function create(cfg, b) {
  const appId = Number(cfg.appId) || 0, dlc = Number(cfg.proDlcAppId) || 0;
  if (!sw || !appId) return { ...b, available: false, why: !sw ? "steamworks.js missing" : "no Steam app id in this build" };
  let client;
  try { client = sw.init(appId); } catch (e) { return { ...b, available: false, why: "Steam is not running (" + e.message + ")" }; }

  const ticket = async () => {
    const t = await client.auth.getAuthTicketForWebApi(cfg.ticketIdentity || "oat-signin", 10);
    return { ticket: t.getBytes().toString("hex") };
  };

  return {
    ...b,
    name: "steam",
    available: true,
    async signIn() { return { store: "steam", ...(await ticket()) }; },
    async proof() { return ticket(); },
    async buyPro() {
      if (!dlc) return { purchased: false, why: "no Pro DLC id" };
      if (client.apps.isDlcInstalled(dlc)) return { purchased: true, proof: await ticket() };
      client.overlay.activateToStore(dlc, 0 /* StoreFlag.None */);
      const t0 = Date.now();
      while (Date.now() - t0 < 15 * 60 * 1000) {
        await new Promise((r) => setTimeout(r, 2000));
        if (client.apps.isDlcInstalled(dlc)) return { purchased: true, proof: await ticket() };
      }
      return { purchased: false };
    },
    async achievement(id) {
      if (typeof id !== "string" || !/^[A-Z0-9_]{1,64}$/.test(id)) return false;
      return client.achievement.activate(id);
    },
    async presence(text) {
      client.localplayer.setRichPresence("steam_display", "#Status");
      client.localplayer.setRichPresence("status", typeof text === "string" ? text.slice(0, 120) : null);
      return true;
    },
    async openStorePage() { client.overlay.activateToStore(appId, 0); return true; },
  };
}

/* Called by main.js before the first window when this is a Steam build with an app id:
   relaunch through Steam if started outside it, and turn the overlay on. */
function beforeReady(cfg) {
  const appId = Number(cfg.appId) || 0;
  if (!sw || !appId) return { relaunched: false };
  try { if (sw.restartAppIfNecessary(appId)) return { relaunched: true }; } catch {}
  try { sw.electronEnableSteamOverlay(); } catch {}
  return { relaunched: false };
}

module.exports = { create, beforeReady };
