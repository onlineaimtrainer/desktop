/* Discord Rich Presence over Discord's local pipe: "Online Aim Trainer, Training Flick, Gold"
   on the player's Discord profile while the app is open. No library: the protocol is a
   handful of framed JSON messages, and an open-source app with fewer dependencies is easier
   to trust.

     frame   = int32 LE opcode, int32 LE length, UTF-8 JSON
     opcodes   0 handshake { v: 1, client_id }, 1 frame (commands), 2 close, 3 ping, 4 pong
     pipe      Windows \\?\pipe\discord-ipc-0..9; elsewhere $XDG_RUNTIME_DIR, TMPDIR, TMP or
               /tmp, plus /discord-ipc-0..9

   Quiet by design: if Discord isn't running nothing happens, and it tries again every 30s.
   Updates are throttled to one per 15s (Discord allows 5 per 20s), the last one wins.
   Only things the player earned are ever shown (docs/stores.md rule 5): the page sends its
   state, the drill and the earned best rank; this file clamps every string. */
"use strict";
const net = require("net");
const path = require("path");

const CLIENT_ID = "1580058762666840241";   // the "Online Aim Trainer" Discord app (src/data/discordLink.js)
const RETRY_MS = 30000;
const MIN_GAP_MS = 15000;

function pipePaths() {
  if (process.platform === "win32") return Array.from({ length: 10 }, (_, i) => "\\\\?\\pipe\\discord-ipc-" + i);
  const base = process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || process.env.TMP || process.env.TEMP || "/tmp";
  const dirs = [base, path.join(base, "app/com.discordapp.Discord"), path.join(base, "snap.discord")];
  return dirs.flatMap((d) => Array.from({ length: 10 }, (_, i) => path.join(d, "discord-ipc-" + i)));
}

function encode(op, data) {
  const json = Buffer.from(JSON.stringify(data), "utf8");
  const head = Buffer.alloc(8);
  head.writeInt32LE(op, 0);
  head.writeInt32LE(json.length, 4);
  return Buffer.concat([head, json]);
}

function create() {
  let sock = null, ready = false, connecting = false, closed = false;
  let want = null, sentAt = 0, timer = null, retry = null, nonce = 0, buf = Buffer.alloc(0);

  function tryPipe(paths, i) {
    if (i >= paths.length || closed) { connecting = false; schedule(); return; }
    const s = net.createConnection(paths[i]);
    let ok = false;
    s.once("connect", () => {
      ok = true; sock = s; connecting = false;
      s.on("data", onData);
      s.on("close", () => { sock = null; ready = false; schedule(); });
      s.on("error", () => {});
      s.write(encode(0, { v: 1, client_id: CLIENT_ID }));
    });
    s.once("error", () => { if (!ok) { s.destroy(); tryPipe(paths, i + 1); } });
  }
  function connect() {
    if (sock || connecting || closed) return;
    connecting = true;
    tryPipe(pipePaths(), 0);
  }
  function schedule() {
    if (closed || retry) return;
    retry = setTimeout(() => { retry = null; if (want) connect(); }, RETRY_MS);
  }
  function onData(chunk) {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 8) {
      const op = buf.readInt32LE(0), len = buf.readInt32LE(4);
      if (buf.length < 8 + len) return;
      const body = buf.subarray(8, 8 + len).toString("utf8");
      buf = buf.subarray(8 + len);
      let msg = null; try { msg = JSON.parse(body); } catch {}
      if (op === 3 && sock) sock.write(encode(4, msg || {}));
      else if (op === 2) { if (sock) sock.destroy(); }
      else if (op === 1 && msg && msg.evt === "READY") { ready = true; sentAt = 0; flush(); }
    }
  }
  function flush() {
    if (!ready || !sock) { connect(); return; }
    const wait = sentAt + MIN_GAP_MS - Date.now();
    if (wait > 0) { if (!timer) timer = setTimeout(() => { timer = null; flush(); }, wait); return; }
    sentAt = Date.now();
    sock.write(encode(1, { cmd: "SET_ACTIVITY", args: { pid: process.pid, activity: want && want.activity ? want.activity : null }, nonce: String(++nonce) }));
  }

  return {
    /** activity: a Discord activity object, or null to clear */
    set(activity) { want = { activity }; flush(); },
    clear() { want = { activity: null }; flush(); },
    close() {
      closed = true;
      clearTimeout(timer); clearTimeout(retry);
      if (sock) { try { sock.write(encode(1, { cmd: "SET_ACTIVITY", args: { pid: process.pid, activity: null }, nonce: String(++nonce) })); } catch {} sock.destroy(); }
    },
  };
}

/* What the page may say, checked here (the page is ours, but the bridge is a boundary).
   { on, state: "menu"|"run"|"results"|"practice", drill, rank, since, url } */
const RANKS = ["Iron", "Bronze", "Silver", "Gold", "Platinum", "Diamond", "Ascendant", "Immortal", "Radiant"];
const clampStr = (s, n) => (typeof s === "string" ? s.replace(/[\u0000-\u001f]/g, "").slice(0, n) : "");
function activityOf(p, origin) {
  if (!p || p.on === false) return null;
  const drill = clampStr(p.drill, 40);
  const rank = RANKS.includes(p.rank) ? p.rank : "";
  const details = p.state === "run" ? (drill ? "Training " + drill : "Training")
    : p.state === "practice" ? (drill ? "Practicing " + drill : "Practicing")
    : p.state === "results" ? (drill ? "Just played " + drill : "Looking at results")
    : "In the menu";
  const a = { details, assets: { large_image: "logo", large_text: "Online Aim Trainer" }, instance: false };
  if (rank) { a.state = "Best rank: " + rank; a.assets.small_image = "rank-" + rank.toLowerCase(); a.assets.small_text = rank; }
  const since = Number(p.since);
  if (since > 1.6e12 && since <= Date.now() + 60000) a.timestamps = { start: Math.floor(since) };
  // the button links the player's own page, or the site; never another origin
  let url = origin + "/";
  if (typeof p.url === "string") { try { const u = new URL(p.url, origin); if (u.origin === origin) url = u.href; } catch {} }
  a.buttons = [{ label: "Train on Online Aim Trainer", url }];
  return a;
}

module.exports = { create, activityOf, CLIENT_ID };
