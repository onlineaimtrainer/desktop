/**
 * DESKTOP MATCH: the Windows pointer speed that makes the desktop cursor move like the
 * player's crosshair, so every hour on the desktop trains the same hand distances.
 *
 * The game sens never changes here (that is the player's aim memory); Windows does.
 *
 * The match is near the crosshair (0% monitor distance match): a small hand movement
 * moves the cursor as many pixels as it moves the crosshair's aim point on screen.
 *   game    px per count = sens * yaw * DEG * f, with f = (H/2) / tan(vfov/2), the
 *           vertical focal length in physical pixels. tan(vfov/2) = tan(fov/2) * 9/16 for
 *           a FOV measured across 16:9 (Valorant, Overwatch), * 3/4 across 4:3 (Source,
 *           Apex): src/data/games.js `fov`. Hor+ games keep the vertical FOV across
 *           aspect ratios, so the screen's height is what counts.
 *   desktop px per count = WIN_MULT[speed], with Enhance Pointer Precision off
 * DPI cancels out: the desktop and the game read the same mouse counts.
 *
 * Display only: never perf01, rating, XP or the board. Free for everyone.
 *
 * One copy for: the Sens drawer (panels.js), /desktop-sensitivity-match.html, the
 * downloadable Apply / Undo files, and the desktop app, whose bundle step writes
 * psScript() to build/mouse.ps1 (shells/desktop/scripts/bundle.mjs).
 *
 * Injected by components/DesktopMatchKit.astro as window.OAT_DM under the intensity.js
 * contract: nothing at top level, no closing script tag.
 */
export function makeDesktopMatch() {
  const DEG = Math.PI / 180;
  /* Windows' pointer speed 1..20 (Settings > Mouse; the registry's MouseSensitivity) and the
     cursor pixels it moves per mouse count with Enhance Pointer Precision off. Index 0 unused.
     The old Control Panel slider has 11 notches: notch k is speed 2(k-1), 1 at the far left. */
  const WIN_MULT = [0, 1 / 32, 1 / 16, 1 / 8, 2 / 8, 3 / 8, 4 / 8, 5 / 8, 6 / 8, 7 / 8, 1,
    1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.25, 3.5];
  const DEFAULT_SPEED = 10;

  /** { yaw, sens, fov (degrees), basis ("16:9" | "4:3"), hpx (game resolution height), cur }
      -> { target, speed, mult, off (fraction), edge: "low"|"high"|null, cur, ratio (cur ÷ target) } */
  function match(o) {
    const yaw = +o.yaw, sens = +o.sens, fov = +o.fov, hpx = +o.hpx;
    if (!(yaw > 0 && sens > 0 && fov > 10 && fov < 170 && hpx > 100)) return null;
    const f = (hpx / 2) / (Math.tan(fov / 2 * DEG) * (o.basis === "4:3" ? 3 / 4 : 9 / 16));
    const target = sens * yaw * DEG * f;
    let speed = 1, best = Infinity;
    for (let s = 1; s <= 20; s++) {
      // compare on a log scale: 0.25 against 0.5 is as far off as 1 against 2
      const d = Math.abs(Math.log(WIN_MULT[s] / target));
      if (d < best) { best = d; speed = s; }
    }
    const mult = WIN_MULT[speed];
    const cur = Math.min(20, Math.max(1, Math.round(+o.cur || DEFAULT_SPEED)));
    return {
      target, speed, mult,
      off: mult / target - 1,
      edge: target < WIN_MULT[1] * 0.9 ? "low" : target > WIN_MULT[20] * 1.1 ? "high" : null,
      cur, ratio: WIN_MULT[cur] / target,
    };
  }

  // the physical height of this screen, the usual game resolution height
  function screenHpx() {
    try {
      const h = Math.round(screen.height * (window.devicePixelRatio || 1));
      return h > 100 ? h : 1080;
    } catch (e) { return 1080; }
  }

  function platform() {
    try {
      const p = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "";
      if (/win/i.test(p)) return "windows";
      if (/mac/i.test(p)) return "mac";
      if (/linux|x11|cros/i.test(p)) return "linux";
    } catch (e) {}
    return "other";
  }

  /* The PowerShell that reads, applies or undoes the setting. It reads $env:OAT_OP
     (get | apply | undo) and $env:OAT_SPEED (1..20). Runs as the user: HKCU only, no admin.
     Apply first saves what was there (once, so a second Apply never overwrites the
     original), then sets the speed and turns Enhance Pointer Precision off, live, through
     SystemParametersInfo with update + broadcast (no sign-out needed). Undo puts the saved
     values back, or Windows' defaults (speed 10, precision on) if there is no saved copy. */
  function psScript() {
    return [
      "$ErrorActionPreference = 'Stop'",
      "$op = \"$env:OAT_OP\"",
      "$speed = [int]\"0$env:OAT_SPEED\"",
      "Add-Type -Namespace OAT -Name Mouse -MemberDefinition @'",
      "[DllImport(\"user32.dll\", SetLastError=true)] public static extern bool SystemParametersInfo(uint a, uint b, ref int c, uint d);",
      "[DllImport(\"user32.dll\", SetLastError=true)] public static extern bool SystemParametersInfo(uint a, uint b, int[] c, uint d);",
      "[DllImport(\"user32.dll\", SetLastError=true)] public static extern bool SystemParametersInfo(uint a, uint b, IntPtr c, uint d);",
      "'@",
      "# SPI_GETMOUSESPEED 0x70, SPI_SETMOUSESPEED 0x71, SPI_GETMOUSE 3, SPI_SETMOUSE 4",
      "# 3 = save to the user's profile and tell every window",
      "$cur = 0; [void][OAT.Mouse]::SystemParametersInfo(0x70, 0, [ref]$cur, 0)",
      "$acc = New-Object int[] 3; [void][OAT.Mouse]::SystemParametersInfo(3, 0, $acc, 0)",
      "# Live through SystemParametersInfo; if Windows refuses (it does outside a signed-in",
      "# desktop, error 1459), the same values go into the registry and apply at next sign-in.",
      "$script:later = ''",
      "function Set-Mouse([int]$sp, [int]$t1, [int]$t2, [int]$ac) {",
      "  $k = 'HKCU:\\Control Panel\\Mouse'",
      "  if (-not [OAT.Mouse]::SystemParametersInfo(0x71, 0, [IntPtr]$sp, 3)) { Set-ItemProperty $k MouseSensitivity ([string]$sp); $script:later = ' Sign out and back in to finish.' }",
      "  if (-not [OAT.Mouse]::SystemParametersInfo(4, 0, [int[]]($t1, $t2, $ac), 3)) {",
      "    Set-ItemProperty $k MouseThreshold1 ([string]$t1); Set-ItemProperty $k MouseThreshold2 ([string]$t2); Set-ItemProperty $k MouseSpeed ([string]$ac)",
      "    $script:later = ' Sign out and back in to finish.'",
      "  }",
      "}",
      "$dir = Join-Path $env:APPDATA 'OnlineAimTrainer'",
      "$saved = Join-Path $dir 'mouse-before.txt'",
      "if ($op -eq 'get') {",
      "  Write-Output ('{\"speed\":' + $cur + ',\"precision\":' + ($(if ($acc[2] -ne 0) { 'true' } else { 'false' })) + ',\"saved\":' + ($(if (Test-Path $saved) { 'true' } else { 'false' })) + '}')",
      "  exit 0",
      "}",
      "if ($op -eq 'apply') {",
      "  if ($speed -lt 1 -or $speed -gt 20) { throw 'speed must be 1 to 20' }",
      "  if (-not (Test-Path $saved)) {",
      "    New-Item -ItemType Directory -Force -Path $dir | Out-Null",
      "    Set-Content -Path $saved -Value ('' + $cur + ',' + $acc[0] + ',' + $acc[1] + ',' + $acc[2])",
      "  }",
      "  Set-Mouse $speed 0 0 0",
      "  Write-Output ('Pointer speed is now ' + $speed + ' of 20, Enhance pointer precision is off.' + $script:later)",
      "  exit 0",
      "}",
      "if ($op -eq 'undo') {",
      "  $v = @(10, 6, 10, 1)",
      "  if (Test-Path $saved) { $v = (Get-Content $saved -Raw).Trim().Split(',') | ForEach-Object { [int]$_ } }",
      "  Set-Mouse $v[0] $v[1] $v[2] $v[3]",
      "  if (Test-Path $saved) { Remove-Item $saved }",
      "  Write-Output ('Pointer speed is back to ' + $v[0] + ' of 20.' + $script:later)",
      "  exit 0",
      "}",
      "throw 'unknown op'",
    ].join("\r\n");
  }

  /* A .cmd a player double-clicks: a batch and PowerShell hybrid (the first line is a
     batch label and a PowerShell comment opener), so it needs no execution-policy change
     and nothing installed. Plain text, readable before running. */
  function cmdFile(op, speed) {
    const s = Math.min(20, Math.max(1, Math.round(+speed || DEFAULT_SPEED)));
    return [
      "<# : Online Aim Trainer, desktop match (onlineaimtrainer.com/desktop-sensitivity-match.html)",
      "@echo off",
      op === "apply"
        ? "rem Sets Windows pointer speed to " + s + " of 20 and turns off Enhance pointer precision."
        : "rem Puts your pointer speed and Enhance pointer precision back as they were.",
      "rem Your current values are saved first, in %APPDATA%\\OnlineAimTrainer\\mouse-before.txt.",
      "rem Runs as you: no admin rights, nothing installed. The PowerShell it runs is below.",
      "set \"OAT_OP=" + (op === "apply" ? "apply" : "undo") + "\"",
      "set \"OAT_SPEED=" + s + "\"",
      "set \"OAT_FILE=%~f0\"",
      "powershell -NoProfile -ExecutionPolicy Bypass -Command \"iex ((Get-Content -LiteralPath $env:OAT_FILE) -join [char]10)\"",
      "echo.",
      "pause",
      "exit /b",
      "#>",
      psScript(),
      "",
    ].join("\r\n");
  }

  return { WIN_MULT, DEFAULT_SPEED, match, screenHpx, platform, psScript, cmdFile };
}
