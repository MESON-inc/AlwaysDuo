<p align="center"><img src="docs/img/hero.webp" alt="A player and a cream-white cat sit side by side on a sofa, watching a game on a large screen"></p>

# AlwaysDuo

[日本語](README.ja.md) | [Website](https://meson-inc.github.io/AlwaysDuo/en/) | [Download](https://github.com/MESON-inc/AlwaysDuo/releases/latest)

Before first use, both guests and signed-in players must agree to the terms and privacy policy. Both documents are available offline in the app. While sharing, your AI can request images without asking each time. Stopping cannot recall images already sent.

**Internal testing** · [AlwaysDuo DEV downloads and test instructions](https://github.com/MESON-inc/AlwaysDuo/releases/tag/v0.1.0-dev.1) for Windows x64 and Apple silicon Macs.

AlwaysDuo shows the game you are playing to your AI, so you can play and talk together. You choose one window, check the preview, and say "Let's play a game together!"

- Works with ordinary games in windowed or borderless mode. It adds nothing to the game.
- The AI can look at the current screen, look closer at small text, and look back up to 15 seconds.
- It watches and talks. It does not control the game or record audio.

| | |
| --- | --- |
| Supported AI | dots (OpenAI) |
| Supported systems | Windows x64, macOS on Apple Silicon |

## Get started

1. Cloud-enabled builds use your AI’s MCP connector settings. For the local skill, connect dots to the gaming PC.
2. Download AlwaysDuo from [Releases](https://github.com/MESON-inc/AlwaysDuo/releases/latest) and compare the file with the SHA-256 in the release notes.
   - **Windows**: extract the whole ZIP to a folder that can stay there, then open `AlwaysDuo.exe`. If you see "Windows protected your PC", choose "More info", then "Run anyway".
   - **Mac**: move `AlwaysDuo.app` to Applications first, then open it. If macOS blocks it, choose "Open Anyway" in System Settings under Privacy & Security. Allow Screen Recording there too.
3. Select **Connect AI**. On cloud-enabled builds choose **Connect to cloud**, add the URL to your AI’s MCP settings, select the provider and generate a code. Enter it on the authorization page only. Choose **Other connections** for local MCP, the skill or CLI. On earlier releases use **Register the skill**.
4. Choose your game window, press "Open preview", check it, and press "Start sharing".
5. Say "Let's play a game together!" to your dot.

The warnings can appear because the Windows app has no publisher signature and the Mac app is not notarized by Apple.

## What is shared

Only the window you choose and the game name you enter. Pictures the AI opens become part of your conversation and are sent to its online service (OpenAI for dots), so check the preview for notifications, chat and personal details. On cloud builds, requested frames, the game name and up to 15 seconds of history pass through a Cloudflare relay. The relay does not write images to the database. Pairing alone shares nothing. Stop sharing blocks new requests. The AI provider handles previously delivered images.

Local connections bypass the relay. The skill and CLI save JPEGs in `~/.alwaysduo/sessions/.client/images` and clean up files older than 15 minutes on the next capture. Dedicated MCP handles images in memory. [Connection and build settings](docs/connections.md)

Exclusive fullscreen games and games that block screen capture may appear black.

## Repository

| Folder | Content |
| --- | --- |
| [`app/`](app) | The desktop app (Electron) |
| [`skill/`](skill) | The skill and the CLI the AI uses. [How they talk to the app](skill/PROTOCOL.md) |
| [`docs/`](docs) | The website |

## Development

You need Node.js 22.12 or later.

```sh
cd app
npm ci
npm start                    # open the app
npm test
npm run package -- win32     # or darwin. Writes to app/dist
```

Build the Mac package on a Mac. "Register the skill" also works when you run from source and links to this repository.
For a first registration without the app window, run `node skill/register.mjs`. To move from the source version to a downloaded app, unregister in the source version first.

Report problems and ideas in [Issues](https://github.com/MESON-inc/AlwaysDuo/issues). We are preparing a Unity SDK that lets your own game tell the AI what is happening in it.

## License

[MIT](LICENSE) © 2026 MESON, Inc.

AlwaysDuo is not an OpenAI product and is not affiliated with or endorsed by OpenAI. ChatGPT and dots are services of OpenAI.
