/* Desktop match in the app (src/data/desktopMatch.js): read, apply or undo the Windows
   pointer speed with one click, no downloaded file. Windows only; elsewhere the method is
   absent and the Sens drawer shows the number and the steps instead.

   The PowerShell is the same text the web's downloadable .cmd runs: scripts/bundle.mjs writes
   psScript() to build/mouse.ps1, which ships as a resource. It runs as the player (HKCU only,
   no admin), saves what was there before the first apply, and Undo restores it.

   The page passes { op: "get"|"apply"|"undo", speed }; both are checked here. */
"use strict";
const { execFile } = require("child_process");
const fs = require("fs");
const path = require("path");

function create(resDir) {
  if (process.platform !== "win32") return null;
  let script = null;
  try { script = fs.readFileSync(path.join(resDir, "mouse.ps1"), "utf8"); } catch { return null; }
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  const ps = (op, speed) => new Promise((resolve, reject) => {
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded], {
      env: { ...process.env, OAT_OP: op, OAT_SPEED: String(speed || 0) },
      windowsHide: true, timeout: 20000,
    }, (err, stdout) => (err ? reject(err) : resolve(String(stdout || "").trim())));
  });
  const get = async () => { try { return JSON.parse((await ps("get")).split(/\r?\n/).pop()); } catch { return null; } };
  return async function mouseSpeed(o) {
    const op = o && o.op;
    if (op === "get") return get();
    if (op === "apply") {
      const speed = Number(o.speed);
      if (!Number.isInteger(speed) || speed < 1 || speed > 20) throw new Error("speed must be 1 to 20");
      await ps("apply", speed);
    } else if (op === "undo") {
      await ps("undo");
    } else throw new Error("unknown op");
    const now = await get();
    return { ok: true, ...(now || {}) };
  };
}

module.exports = { create };
