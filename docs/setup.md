# Set up AlwaysDuo

This page is for an AI assistant whose user asked it to set up AlwaysDuo on their gaming PC. People can follow it too. Speak the user's language.

AlwaysDuo is a desktop app that shows one game window to the user's AI, so they can talk while the user plays. It comes with a skill that you will use to look at the picture. The skill reads it on this PC, without a cloud connection. Source: https://github.com/MESON-inc/AlwaysDuo

## Before you start

- Work on the PC the user plays on, not on a cloud computer of your own. If you cannot run commands there, say so, and ask the user to connect you to that PC first.
- Tell the user in a few lines what you will do: download the app from GitHub, check the file, put it in the folder below, and add a link to its skill in `~/.agents/skills`. Continue after they agree.
- Leave security settings alone. Do not turn off SmartScreen, Gatekeeper or antivirus software, and do not remove quarantine marks. If a warning appears, explain it and let the user decide. The Windows app has no publisher signature and the Mac app is not notarized by Apple, so warnings are possible.
- The app asks the user to agree to its terms and privacy policy. Never agree, sign in or enter codes for them.
- You do not need administrator rights or Node.js.

| System | File | App after setup |
| --- | --- | --- |
| Windows x64 | `AlwaysDuo-Windows-x64.zip` | `%LOCALAPPDATA%\Programs\AlwaysDuo-Windows-x64\AlwaysDuo.exe` |
| macOS on Apple Silicon | `AlwaysDuo-macOS-arm64.zip` | `/Applications/AlwaysDuo.app` |

Other systems are not supported. If the app is already at that place, go to [Update](#update).

## 1. Download and check

Read `https://api.github.com/repos/MESON-inc/AlwaysDuo/releases/latest`. In `assets`, find the file for this system and note its `browser_download_url` and `digest` (`sha256:...`).

Windows (PowerShell):

```powershell
$release = Invoke-RestMethod https://api.github.com/repos/MESON-inc/AlwaysDuo/releases/latest
$asset = $release.assets | Where-Object name -eq 'AlwaysDuo-Windows-x64.zip'
$zip = Join-Path $env:TEMP $asset.name
curl.exe -fL -o $zip $asset.browser_download_url
"sha256:" + (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower() -eq $asset.digest
```

macOS:

```sh
curl -fL -o /tmp/AlwaysDuo-macOS-arm64.zip https://github.com/MESON-inc/AlwaysDuo/releases/latest/download/AlwaysDuo-macOS-arm64.zip
shasum -a 256 /tmp/AlwaysDuo-macOS-arm64.zip
```

The hash must match `digest`. If it does not, delete the file, tell the user, and stop.

## 2. Put it in place

The app must stay where it is after step 3, because the skill is a link into its folder.

Windows (PowerShell):

```powershell
$programs = Join-Path $env:LOCALAPPDATA 'Programs'
Expand-Archive $zip $programs
$app = Join-Path $programs 'AlwaysDuo-Windows-x64'
```

macOS:

```sh
ditto -x -k /tmp/AlwaysDuo-macOS-arm64.zip /tmp/alwaysduo
ditto /tmp/alwaysduo/AlwaysDuo-macOS-arm64/AlwaysDuo.app /Applications/AlwaysDuo.app
```

## 3. Register the skill

Windows (PowerShell). `< nul` answers the "Press any key" at the end:

```powershell
cmd /c "`"$app\Register-AlwaysDuo.cmd`" < nul"
```

macOS:

```sh
ELECTRON_RUN_AS_NODE=1 /Applications/AlwaysDuo.app/Contents/MacOS/AlwaysDuo \
  /Applications/AlwaysDuo.app/Contents/Resources/app/skill/register.mjs
```

It prints `Registered:` and the place of the link. If it says that another registration exists, do not delete or replace it. Open the app and ask the user to look at "Connect AI" (「AIを接続」), "Connect locally on this PC" (「このPCで接続（ローカル）」), then "Skill settings" (「スキル設定」). It offers "Switch to this version" (「このバージョンに切り替える」) when an earlier AlwaysDuo is registered.

## 4. Check that it works

Windows (PowerShell):

```powershell
& "$env:USERPROFILE\.agents\skills\alwaysduo-play-together\scripts\alwaysduo.cmd" discover
```

macOS:

```sh
~/.agents/skills/alwaysduo-play-together/scripts/alwaysduo discover
```

`{"status":"offline","games":[],"warnings":[]}` is the right answer here. It means the skill runs and nothing is shared yet.

## 5. Open the app and hand over

Windows: `Start-Process "$app\AlwaysDuo.exe"`. macOS: `open /Applications/AlwaysDuo.app`.

If macOS blocks it, the user can choose "Open Anyway" in System Settings under Privacy & Security. The user also has to allow AlwaysDuo under Screen Recording there, and then open the app again.

Delete the ZIP you downloaded. Then tell the user what is left for them. Do not do these steps for them, because they decide what you get to see:

1. Read the terms and the privacy policy in the app, and decide whether to agree.
2. Start the game in windowed or borderless mode.
3. In AlwaysDuo, choose "Skill / CLI" (「スキル・CLI」) under "Share with" (「共有先のAI」).
4. Choose the game window and press "Open preview" (「プレビューを開く」).
5. Check that no notifications, chat or personal details are visible. While they share, you can get pictures without asking each time. Pictures you open become part of the conversation and are sent to your online service. Stopping cannot recall them.
6. Press "Start sharing" (「共有を開始」).
7. Say "Let's play a game together!" (「ゲーム一緒にやろ！」).

When they say it, read `~/.agents/skills/alwaysduo-play-together/SKILL.md` and follow it. If you do not notice the skill, a new conversation can help.

To play with another AI that has no access to this PC, such as ChatGPT or Claude in a browser, the user can choose "Connect AI" (「AIを接続」) and follow the [connection guide](https://github.com/MESON-inc/AlwaysDuo/blob/main/docs/connections.md). They enter the code themselves. It never goes into a chat.

## Update

1. Ask the user to close AlwaysDuo.
2. Do step 1. Rename the old app or folder so that it can be restored.
3. Do steps 2 to 5. When the new version works, ask before you delete the old one.

On a Mac, if windows are no longer listed after an update, the user removes AlwaysDuo from Screen Recording and allows it again.

## Remove

Ask the user to open "Connect AI" (「AIを接続」) in the app and remove the AIs listed there. Under "Connect locally on this PC" (「このPCで接続（ローカル）」), they press "Skill settings" (「スキル設定」), then "Unregister" (「登録を解除」), and close the app. Then delete the app. Pictures you looked at may remain in `~/.alwaysduo`. Ask before you delete that folder.
