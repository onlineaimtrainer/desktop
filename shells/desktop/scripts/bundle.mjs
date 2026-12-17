/* Copies the game out of the repo's dist/ into build/game (what the app serves from disk),
   and writes build/store.json (which store this build is for, plus that store's public ids
   from src/data/stores.js).

     npm run build                                       # at the repo root, first
     node shells/desktop/scripts/bundle.mjs [--store=steam] [--channel=staging]

   Only the game page and what it loads are bundled (docs/stores.md "Bundle only the game"):
   every other page, the API and profiles load live, so a change outside the game page needs
   no store build. The list is an allowlist on purpose: a new kind of file the game needs
   fails the check below instead of silently loading from the network.

   Fails if dist/ is missing or dirty-stamped for a release (--release), or if index.html
   references a root asset that isn't bundled. */
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { STORES, STORE_KEYS, fill } from "../../../src/data/stores.js";
import { makeDesktopMatch } from "../../../src/data/desktopMatch.js";

const here = dirname(fileURLToPath(import.meta.url));
const shellDir = join(here, "..");
const root = join(shellDir, "..", "..");
const dist = join(root, "dist");
const out = join(shellDir, "build");
const game = join(out, "game");

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")).map(([k, v]) => [k, v ?? "true"]));
const store = args.store || "itch";
const channel = args.channel === "staging" ? "staging" : "prod";
if (!STORES[store] || store === "web") { console.error(`unknown store "${store}" (have: ${STORE_KEYS.filter((k) => k !== "web").join(", ")})`); process.exit(2); }
if (!existsSync(join(dist, "index.html"))) { console.error("dist/ is missing: run `npm run build` at the repo root first"); process.exit(2); }

const version = JSON.parse(readFileSync(join(dist, "version.json"), "utf8"));
if (args.release && /-dirty$/.test(version.sha)) { console.error(`dist/ was built from a dirty tree (${version.sha}); commit, rebuild, then bundle`); process.exit(2); }

// what the game page needs: the page, its scripts and styles, and what the game loads at runtime
const FILES = ["index.html", "render-worker.js", "favicon.ico", "favicon.svg", "favicon-96x96.png", "logo.svg",
  "apple-touch-icon.png", "site.webmanifest", "web-app-manifest-192x192.png", "web-app-manifest-512x512.png"];
const DIRS = ["_astro", "fonts", "gun", "sfx", "vendor"];

rmSync(out, { recursive: true, force: true });
mkdirSync(game, { recursive: true });
for (const f of FILES) if (existsSync(join(dist, f))) cpSync(join(dist, f), join(game, f));
for (const d of DIRS) if (existsSync(join(dist, d))) cpSync(join(dist, d), join(game, d), { recursive: true });

const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const files = walk(game).map((p) => "/" + relative(game, p).split(sep).join("/")).sort();

// every root asset index.html points at (not a page link) must be in the bundle
const html = readFileSync(join(game, "index.html"), "utf8");
const refs = [...html.matchAll(/(?:src|href)="(\/[^"#?]*)"/g)].map((m) => m[1]);
const assetLike = (p) => /\.(js|mjs|css|woff2?|ttf|png|svg|ico|webp|jpg|webmanifest|mp3|ogg|wav|json)$/i.test(p) && !p.includes("${");
const missing = [...new Set(refs.filter(assetLike))].filter((p) => !files.includes(p));
if (missing.length) { console.error("index.html loads assets the bundle lacks:\n  " + missing.join("\n  ")); process.exit(1); }

writeFileSync(join(game, "manifest.json"), JSON.stringify({ sha: version.sha, build: version.build, builtAt: version.builtAt, files }, null, 0));

// the public facts each store's adapter needs (no secrets live in stores.js)
const pub = (k) => {
  const s = STORES[k];
  return { name: s.name, appId: s.appId ?? null, proDlcAppId: s.proDlcAppId ?? null, ticketIdentity: s.ticketIdentity ?? null, storeUrl: fill(k, s.storeUrl) };
};
writeFileSync(join(out, "store.json"), JSON.stringify({ store, channel, sha: version.sha, build: version.build, stores: { [store]: pub(store) } }, null, 2));

// the desktop match's PowerShell (adapters/mouse.js runs it): the same text the web's .cmd carries
writeFileSync(join(out, "mouse.ps1"), makeDesktopMatch().psScript());

const bytes = files.reduce((n, f) => n + statSync(join(game, f)).size, 0);
console.log(`bundled ${files.length} files (${(bytes / 1048576).toFixed(1)} MB) of ${version.sha} (build ${version.build}) for ${store}/${channel}`);
