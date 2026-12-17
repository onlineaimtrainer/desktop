/**
 * Every per-store fact, typed once (docs/stores.md is the plan and the reasons).
 *
 * Read by:
 *   - components/StoreKit.astro -> window.OAT_STORES + window.OAT_PLATFORM, on every page
 *   - worker/stores/*.js        -> which stores are live, their public ids
 *   - shells/desktop            -> the store a packaged build was made for (store.json)
 *   - tools/release/*.mjs       -> channels and upload targets
 *
 * Rules:
 *   - Public facts only. Secrets (Steam Web API key, store API keys) are Worker secrets or
 *     the gitignored .release.env, never this file: it ships to every visitor.
 *   - A store is OFF until its ids are filled in (`live()` below), the same rule as Paddle:
 *     no price id, no gate. Nothing in the web build changes while every store is off.
 *   - `caps` say what the build in that store may do. The game reads caps, never a store
 *     name, so adding a store is an entry here plus an adapter in its shell.
 *       externalPay   our own checkout (Paddle) is allowed in that build
 *       storePay      Pro is sold through the store's own checkout (bridge.buyPro)
 *       achievements  the store has achievements we can unlock (earned ranks and XP only)
 *       overlay       the store draws an in-game overlay (it drops pointer lock: the game pauses)
 *       richPresence  the store shows "Warming up: Flick, Gold" to friends
 *       systemBrowserAuth  Google sign-in must open the system browser (embedded webviews
 *                     are refused by Google); the email code works in place everywhere
 *   - JSON-serialisable: no functions in STORES (it is serialised into the page).
 */

/** Store builds below this OAT_BUILD are told to update (the emergency brake). Raise it only
 *  when the server can no longer serve older clients, e.g. after the second half of a
 *  two-phase SCORE_V change. */
export const MIN_BUILD = 0;

export const STORES = {
  web: {
    name: "Web",
    shell: "browser",
    pay: "paddle",
    cut: "Paddle: about 5% + $0.50",
    caps: { externalPay: true, storePay: false, achievements: false, overlay: false, richPresence: false, systemBrowserAuth: false },
  },

  steam: {
    name: "Steam",
    shell: "electron",
    pay: "steam",
    cut: "30% of the first $10M",
    // filled in when the Steamworks app exists (Steam Direct paid): the game and the Pro DLC
    appId: null,
    proDlcAppId: null,
    // identity string the client passes to GetAuthTicketForWebApi; the Worker must send the same
    ticketIdentity: "oat-signin",
    channels: { staging: "staging", prod: "default" },
    storeUrl: "https://store.steampowered.com/app/{appId}/",
    updateUrl: "steam://nav/games/details/{appId}",
    caps: { externalPay: false, storePay: true, achievements: true, overlay: true, richPresence: true, systemBrowserAuth: true },
  },

  itch: {
    name: "itch.io",
    shell: "electron",
    pay: "paddle",
    cut: "0-10%, our choice",
    project: null,                       // "<user>/<game>", for butler push
    channels: { staging: "staging", prod: "{os}" },
    storeUrl: "https://{project}",
    updateUrl: null,                     // the itch app updates by itself
    caps: { externalPay: true, storePay: false, achievements: false, overlay: false, richPresence: false, systemBrowserAuth: true },
  },

  /* The Windows app from our own site (/desktop-app.html): the same Electron build, an NSIS
     installer in R2 under dl/<channel>/ (worker/downloads.js), updated by electron-updater
     from that feed. Pro through Paddle, as on the web. Unsigned for now (SmartScreen asks
     "More info, Run anyway"); signing comes with the open-source repo. */
  direct: {
    name: "Windows app",
    shell: "electron",
    pay: "paddle",
    cut: "0%",
    feedUrl: "https://onlineaimtrainer.com/dl/{channel}/",
    channels: { staging: "staging", prod: "prod" },
    storeUrl: "https://onlineaimtrainer.com/desktop-app.html",
    updateUrl: "https://onlineaimtrainer.com/desktop-app.html",
    caps: { externalPay: true, storePay: false, achievements: false, overlay: false, richPresence: true, systemBrowserAuth: true },
  },

  epic: {
    name: "Epic Games Store",
    shell: "electron",
    pay: "paddle",                       // Epic allows our own checkout; Epic's is optional
    cut: "0% on the first $1M a year per product (verify for 2026), then 12%",
    productId: null,
    sandboxId: null,
    channels: { staging: "stage", prod: "live" },
    storeUrl: null,
    updateUrl: "com.epicgames.launcher://store/",
    caps: { externalPay: true, storePay: false, achievements: true, overlay: true, richPresence: true, systemBrowserAuth: true },
  },

  msstore: {
    name: "Microsoft Store",
    shell: "electron",
    pay: "msstore",                      // games must use Microsoft's commerce
    cut: "12%",
    productId: null,                     // Store ID, e.g. 9N...
    proAddOnId: null,
    channels: { staging: "flight", prod: "public" },
    storeUrl: "https://apps.microsoft.com/detail/{productId}",
    updateUrl: "ms-windows-store://pdp/?productid={productId}",
    caps: { externalPay: false, storePay: true, achievements: false, overlay: false, richPresence: false, systemBrowserAuth: true },
  },

  discord: {
    name: "Discord",
    shell: "discord",
    pay: "discord",
    cut: "(verify)",
    appId: null,
    proSkuId: null,
    channels: { staging: "staging-app", prod: "app" },
    storeUrl: null,
    updateUrl: null,                     // ships with the web deploy
    caps: { externalPay: false, storePay: true, achievements: false, overlay: false, richPresence: true, systemBrowserAuth: false },
  },

  overwolf: {
    name: "Overwolf",
    shell: "electron",
    pay: "paddle",                       // (verify) their rules for one-time purchases
    cut: "(verify)",
    appId: null,
    channels: { staging: "testing", prod: "production" },
    storeUrl: null,
    updateUrl: null,
    caps: { externalPay: true, storePay: false, achievements: false, overlay: true, richPresence: false, systemBrowserAuth: true },
  },

  play: {
    name: "Google Play",
    shell: "twa",
    pay: "play",
    cut: "15% on the first $1M a year",
    packageName: null,
    proProductId: null,
    channels: { staging: "internal", prod: "production" },
    storeUrl: "https://play.google.com/store/apps/details?id={packageName}",
    updateUrl: "market://details?id={packageName}",
    caps: { externalPay: false, storePay: true, achievements: false, overlay: false, richPresence: false, systemBrowserAuth: false },
  },

  apple: {
    name: "App Store",
    shell: "capacitor",
    pay: "apple",
    cut: "15% (Small Business Program)",
    bundleId: null,
    appStoreId: null,
    proProductId: null,
    channels: { staging: "testflight", prod: "app-store" },
    storeUrl: "https://apps.apple.com/app/id{appStoreId}",
    updateUrl: "itms-apps://apps.apple.com/app/id{appStoreId}",
    caps: { externalPay: false, storePay: true, achievements: false, overlay: false, richPresence: false, systemBrowserAuth: true },
  },
};

export const STORE_KEYS = Object.keys(STORES);

/** The ids that must exist before a store can go live (Pro sale, sign-in, upload). */
const REQUIRED = {
  web: [],
  steam: ["appId", "proDlcAppId"],
  itch: ["project"],
  direct: [],
  epic: ["productId", "sandboxId"],
  msstore: ["productId", "proAddOnId"],
  discord: ["appId", "proSkuId"],
  overwolf: ["appId"],
  play: ["packageName", "proProductId"],
  apple: ["bundleId", "appStoreId", "proProductId"],
};

/** Is this store configured? Off stores keep every route inert (404) and every upload skipped. */
export function live(key) {
  const s = STORES[key];
  return !!s && (REQUIRED[key] || []).every((f) => s[f] != null && s[f] !== "");
}

/** "{appId}"-style templates filled from the store's own fields; null if any is missing. */
export function fill(key, tpl) {
  const s = STORES[key];
  if (!s || !tpl) return null;
  let missing = false;
  const out = tpl.replace(/\{(\w+)\}/g, (_, f) => (s[f] == null ? ((missing = true), "") : String(s[f])));
  return missing ? null : out;
}
