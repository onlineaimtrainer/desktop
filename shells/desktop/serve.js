/* The shell answers as https://onlineaimtrainer.com (docs/stores.md "Same origin on
   desktop"). For our origin, a path in the bundle's manifest (the game page and its
   assets, scripts/bundle.mjs) is read from disk; anything else (/sb, /api, /net, /m,
   /<username>, every other page) goes to the network, exactly as the browser would.
   So AIM_SB, the oat: keys, the supabase storage key and OAT_ENV are all unchanged.

   Test mode (evals/shells): non-bundle requests for our origin go to the eval server
   instead of production, and every other host is refused, so an eval can never send
   analytics, load a third party or touch the live backend. */
"use strict";
const { net } = require("electron");
const fs = require("fs");
const path = require("path");

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png",
  ".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".ico": "image/x-icon",
  ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".mp3": "audio/mpeg", ".ogg": "audio/ogg",
  ".wav": "audio/wav", ".mp4": "video/mp4", ".webm": "video/webm", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml",
  ".wasm": "application/wasm",
};

/** The bundle: { dir, files: Set<"/path">, sha, build } from build/game/manifest.json. */
function loadBundle(dir) {
  const m = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
  return { dir, files: new Set(m.files), sha: m.sha, build: m.build };
}

/** The request path the bundle would answer, or null. "/" is the game page, as on the Worker. */
function bundlePath(bundle, pathname) {
  let p;
  try { p = decodeURIComponent(pathname); } catch { return null; }
  if (p === "/") p = "/index.html";
  return bundle.files.has(p) ? p : null;   // the manifest holds only normalised paths, so no traversal
}

function install(ses, { origin, bundle, netOrigin = null, test = false, log = null }) {
  ses.protocol.handle("https", async (req) => {
    const u = new URL(req.url);
    if (u.origin === origin) {
      const p = (req.method === "GET" || req.method === "HEAD") ? bundlePath(bundle, u.pathname) : null;
      if (p) {
        if (log) log("bundle", p);
        const body = req.method === "HEAD" ? null : await fs.promises.readFile(path.join(bundle.dir, p));
        return new Response(body, {
          status: 200,
          headers: { "content-type": MIME[path.extname(p).toLowerCase()] || "application/octet-stream", "cache-control": "no-cache", "x-oat-bundle": bundle.sha || "1" },
        });
      }
      if (netOrigin) {
        if (log) log("eval-net", u.pathname);
        const init = { method: req.method, headers: req.headers };
        if (req.method !== "GET" && req.method !== "HEAD") { init.body = await req.arrayBuffer(); }
        return net.fetch(netOrigin + u.pathname + u.search, { ...init, bypassCustomProtocolHandlers: true });
      }
    } else if (test) {
      if (log) log("blocked", u.origin);
      return new Response(null, { status: 403, headers: { "x-oat-blocked": "test" } });
    }
    if (log) log("net", u.origin + u.pathname);
    return net.fetch(req, { bypassCustomProtocolHandlers: true });
  });
  if (test) {
    // plain http (and ws) to anything but the eval server is refused too
    ses.webRequest.onBeforeRequest((d, cb) => {
      const ok = d.url.startsWith("https://") || d.url.startsWith("devtools:") || d.url.startsWith("data:") || d.url.startsWith("blob:") || d.url.startsWith("about:")
        || (netOrigin && d.url.startsWith(netOrigin));
      cb({ cancel: !ok });
    });
  }
}

module.exports = { install, loadBundle, bundlePath, MIME };
