AlwaysDuo (Windows x64)
=======================

AlwaysDuo shares the game window you choose with your AI, so you can
play together. It adds no files to your game, and you do not need Node.js.

Before you start
1. Extract the whole ZIP and put the folder somewhere it can stay.
2. Open AlwaysDuo.exe.
   If you see "Windows protected your PC", choose "More info", then "Run anyway".
   This can appear because the app has no publisher signature.
3. Choose "Connect AI". On cloud builds, choose "Connect to cloud", add the MCP URL
   to your AI and enter the code on the authorization page only.
   For local MCP, the skill or CLI, use "Other connections".

Play together
1. Start your game in windowed or borderless mode.
2. Choose the game window in AlwaysDuo and press "Open preview".
   Nothing is shared with the AI yet.
3. Check the picture and the game name, then press "Start sharing".
4. Say "Let's play a game together!" to your AI.
5. To finish, press "Stop sharing" or close AlwaysDuo.

What is shared
- Only the window you chose and the game name you entered.
  Check that no notifications, chat or personal details are visible.
- Pictures the AI opens become part of your conversation and are sent to its
  online service.
- AlwaysDuo does not record audio, control the game or read its memory.
  Only a game that includes the AlwaysDuo SDK can offer your AI actions.
- Cloud connections use Cloudflare for requested images, up to 15 seconds of history and
  the game name. Local connections bypass the relay. Stopping keeps the registration.
- The skill and CLI save images in %USERPROFILE%\.alwaysduo\sessions\.client\images.
  Those older than 15 minutes are removed at the next capture. You can delete the rest.

Update
Close the old version, extract the new one to another folder and open it.
Press "Switch to this version" to move the registration.

If the picture does not appear
- Do not minimize the game. Use windowed or borderless mode and choose it again.
- Exclusive fullscreen or protected games may appear black.
- If the AI does not notice the skill, try a new conversation.

If you cannot register in the app, Register-AlwaysDuo.cmd makes a first registration.

Check that it works (optional)
Test-AlwaysDuo.cmd checks the app without touching your registration or sharing. It takes about a minute.
You can also try the commands the AI uses in PowerShell. Replace CURSOR with the cursor from
the previous result. Do not use them while you are talking with the AI.
  .\alwaysduo.cmd discover
  .\alwaysduo.cmd join
  .\alwaysduo.cmd watch CURSOR
  .\alwaysduo.cmd observe --high
  .\alwaysduo.cmd replay 5
  .\alwaysduo.cmd stop
Reasons for lost connections are in %USERPROFILE%\.alwaysduo\sessions\share-diagnostics.jsonl.
It holds only times, reasons and failure counts, never pictures or game names.

https://github.com/MESON-inc/AlwaysDuo
