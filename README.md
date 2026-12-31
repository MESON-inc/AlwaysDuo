<p align="center"><img src="docs/img/hero.webp" alt="The AlwaysDuo app, sharing a game window with an AI"></p>

# AlwaysDuo

[日本語](README.ja.md) | [Website](https://meson-inc.github.io/AlwaysDuo/en/) | [Download](https://github.com/MESON-inc/AlwaysDuo/releases/latest)

Before first use, both guests and signed-in players must agree to the terms and privacy policy. Both documents are available offline in the app. While sharing, your AI can request images without asking each time. Stopping cannot recall images already sent.

AlwaysDuo shows the game you are playing to your AI, so you can play and talk together. You choose one window, check the preview, and say "Let's play a game together!"

- Works with ordinary games in windowed or borderless mode. It adds nothing to the game.
- The AI can look at the current screen, look closer at small text, and look back up to 15 seconds.
- It watches and talks. It does not control ordinary games or record audio. Only a game whose developer added the [Unity SDK](sdk/unity/README.md) can offer the AI actions.

| | |
| --- | --- |
| Supported AI | ChatGPT, Claude, Meta Muse and others (cloud), AIs that can use skills such as dots, local MCP |
| Supported systems | Windows x64, macOS on Apple Silicon |

## Get started

Connect dots to your gaming PC and allow it to use the PC. See [OpenAI's introduction to dots](https://openai.com/index/introducing-dots/). Then tell it:

> Please set up AlwaysDuo on this gaming PC. The steps are at https://meson-inc.github.io/AlwaysDuo/setup.md. Before you start, tell me briefly what you will do and wait for my answer. When you are done, tell me what is left for me to do.

The steps your AI follows are in [docs/setup.md](docs/setup.md).

### Set it up yourself

1. Download AlwaysDuo from [Releases](https://github.com/MESON-inc/AlwaysDuo/releases/latest) and compare the file with the SHA-256 in the attached `SHA256SUMS.txt`.
   - **Windows**: extract the whole ZIP to a folder that can stay there, then open `AlwaysDuo.exe`. If you see "Windows protected your PC", choose "More info", then "Run anyway".
   - **Mac**: move `AlwaysDuo.app` to Applications first, then open it. If macOS blocks it, choose "Open Anyway" in System Settings under Privacy & Security. Allow Screen Recording there too.
2. Agree to the terms and the privacy policy, then choose "Continue as guest" or "Sign in with Google".
3. Choose "Connect via cloud", pick your AI and add the URL to its MCP settings. Enter the code on the authorization page only, never in chat. For the skill with dots or a local MCP client, choose "Connect on this PC". See the [connection guide](docs/connections.md).
4. Choose your game window, press "Open preview", check it, and press "Start sharing".
5. Say "Let's play a game together!" to your AI.

The warnings can appear because the Windows app has no publisher signature and the Mac app is not notarized by Apple.

## What is shared

Only the window you choose and the game name you enter. Pictures the AI opens become part of your conversation and are sent to its online service (OpenAI for dots), so check the preview for notifications, chat and personal details. On cloud builds, requested frames, the game name and up to 15 seconds of history pass through a Cloudflare relay. The relay does not write images to the database. Pairing alone shares nothing. Stop sharing blocks new requests. The AI provider handles previously delivered images.

Games with the SDK send the AI what their actions return, on this PC and without the relay.

Local connections bypass the relay. The skill and CLI save JPEGs in `~/.alwaysduo/sessions/.client/images` and clean up files older than 15 minutes on the next capture. Dedicated MCP handles images in memory. [Connection and build settings](docs/connections.md)

Exclusive fullscreen games and games that block screen capture may appear black.

## Repository

| Folder | Content |
| --- | --- |
| [`app/`](app) | The desktop app (Electron) |
| [`skill/`](skill) | The skill and the CLI the AI uses. [How they talk to the app](skill/PROTOCOL.md) |
| [`sdk/unity/`](sdk/unity) | The Unity SDK, for games that let the AI act in them |
| [`docs/`](docs) | The website, and the setup steps for AI assistants |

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

Report problems and ideas in [Issues](https://github.com/MESON-inc/AlwaysDuo/issues).

## License

[MIT](LICENSE) © 2026 MESON, Inc.

AlwaysDuo is not an OpenAI product and is not affiliated with or endorsed by OpenAI. ChatGPT and dots are services of OpenAI.
