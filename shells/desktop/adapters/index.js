/* One adapter per desktop store (docs/stores.md "The platform contract"). Each one is a
   plain object of async methods the page reaches through preload.js as
   window.OAT_SHELL.bridge.<method>. A store that sells through our own checkout (itch.io,
   Epic) needs nothing but openExternal; Steam adds sign-in tickets, the DLC purchase and
   achievements. Every build also gets Discord presence and the desktop match (withShared).

   Every adapter starts from `base`, so a method a store lacks is simply absent and the
   page's caps say so (StoreKit.astro only allows storePay with a working buyPro). */
"use strict";
const { shell } = require("electron");

function base(cfg) {
  return {
    name: cfg.store,
    available: true,
    async openExternal(url) {
      if (typeof url !== "string" || !/^https:\/\//.test(url)) return false;
      await shell.openExternal(url);
      return true;
    },
    async openStorePage() {
      if (!cfg.storeUrl) return false;
      await shell.openExternal(cfg.storeUrl);
      return true;
    },
  };
}

function load(cfg) {
  const b = base(cfg);
  const a = cfg.store === "steam" ? require("./steam").create(cfg, b) : b;
  return withShared(a, cfg);
}

/* What every desktop build has, whatever the store:
   - presence: the player's status on Discord (adapters/discord.js), and on Steam too when
     this is a Steam build (its adapter takes one line of text). The page sends
     { on, state, drill, rank, since, url }; on:false clears it.
   - mouseSpeed: the desktop match, Windows only (adapters/mouse.js).
   Evals (cfg.test) never touch Discord or the player's mouse settings. */
function withShared(a, cfg) {
  const out = { ...a };
  if (!cfg.test) {
    const dc = require("./discord");
    const client = dc.create();
    const steamPresence = typeof a.presence === "function" ? a.presence : null;
    out.presence = async (p) => {
      const act = dc.activityOf(p, cfg.origin);
      client.set(act);
      if (steamPresence) steamPresence(act ? [act.details, act.state].filter(Boolean).join(", ") : null);
      return true;
    };
    out.closePresence = () => client.close();
    const ms = require("./mouse").create(cfg.resDir);
    if (ms) out.mouseSpeed = ms;
  }
  return out;
}

/** The bridge methods preload.js exposes for this adapter (names only). */
const BRIDGE = ["openExternal", "openStorePage", "signIn", "proof", "buyPro", "achievement", "presence", "mouseSpeed"];

module.exports = { load, BRIDGE };
