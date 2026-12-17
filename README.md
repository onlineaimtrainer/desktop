# Online Aim Trainer for desktop

The source of the [Online Aim Trainer](https://onlineaimtrainer.com) desktop app: the free
Windows app on [onlineaimtrainer.com/desktop-app.html](https://onlineaimtrainer.com/desktop-app.html),
and the same app for desktop stores. It's public so you can read exactly what it does on your PC.

## What the app does on your PC

It shows onlineaimtrainer.com in its own window, plus three things a browser tab can't do:

- **Shows your training on Discord** (Rich Presence), for example "Training Flick, Best rank:
  Gold" with a timer. It talks only to the Discord app on your own PC, over Discord's local
  pipe, and only while the "Show on Discord" switch in Settings is on. It only shows things
  you earned: your best rank, never anything bought.
  [`adapters/discord.js`](shells/desktop/adapters/discord.js)
- **Matches your desktop cursor to your aim** when you press Apply in the Sens settings. It sets
  Windows' pointer speed and turns off Enhance pointer precision for your user only (no admin
  rights), after saving what was there so Undo puts it back.
  [`adapters/mouse.js`](shells/desktop/adapters/mouse.js),
  [`src/data/desktopMatch.js`](src/data/desktopMatch.js) (the math and the PowerShell it runs)
- **Updates itself** from `onlineaimtrainer.com/dl/` while you're not playing, and installs the
  update when you quit. [`main.js`](shells/desktop/main.js)

Nothing else on your PC is read or changed. Pages from any other site open in your own browser,
never inside the app, and only onlineaimtrainer.com gets the app's bridge
([`preload.js`](shells/desktop/preload.js)).

## What's here

```
shells/desktop/
  main.js        the window, the origin rules, permissions, updates
  preload.js     the bridge the page gets (our origin only)
  serve.js       serves the bundled game from disk as https://onlineaimtrainer.com
  adapters/      per-store code (Steam) and what every build has (Discord, mouse speed)
  scripts/       bundle.mjs: copies the site's game build into the app
  resources/     the icon
src/data/
  stores.js      each store's public ids and what a build there may do
  desktopMatch.js  the desktop match: pointer speed math and the Apply / Undo PowerShell
```

The trainer itself (the game page the app bundles) is built from the site's own repository,
which isn't public. The app loads everything else (your profile, leaderboards, sign-in) live
from onlineaimtrainer.com, exactly as the website does.

## Building

Releases are built with Electron and electron-builder:

```
cd shells/desktop
npm install
node scripts/bundle.mjs --store=direct   # needs the site's built dist/ next to this repo
npx electron-builder --win nsis
```

The installer isn't code-signed yet, so Windows asks "More info, Run anyway" the first time.

## License

[GPL-3.0](LICENSE). Issues and questions: open an issue here, or ask in the
[Online Aim Trainer Discord](https://onlineaimtrainer.com/discord).
