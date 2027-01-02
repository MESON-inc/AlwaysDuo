# AlwaysDuo SDK for Unity

Lets the player's AI read and act in your own game. You register actions, and the AI runs them with the AlwaysDuo CLI on the same PC, for example from dots. It works next to window sharing and does not need the app to be open.

- Unity 2022.3 or later, in the Editor and in Windows, macOS and Linux builds. On other platforms `TryStart` returns `false`.
- The AI needs the [AlwaysDuo skill](../../README.md) on that PC. Cloud connections and the local MCP cannot run actions.

## Install

Add this to `Packages/manifest.json`. Pin a commit by putting its hash after `#`.

```json
"com.meson.alwaysduo": "https://github.com/MESON-inc/AlwaysDuo.git?path=/sdk/unity#COMMIT"
```

If your code is in an assembly definition, add a reference to `AlwaysDuo`.

## Offer actions

```csharp
using System.Threading.Tasks;
using AlwaysDuo;
using Newtonsoft.Json.Linq;

AlwaysDuoGame.Register(new GameAction
{
    Id = "door.open",
    Description = "Opens a door the player can see. Fails if it is locked.",
    ArgsSchema = JObject.Parse("{\"type\":\"object\",\"properties\":{\"door\":{\"type\":\"string\"}},\"required\":[\"door\"]}"),
    Execute = args =>
    {
        bool isOpen = TryOpenDoor((string)args["door"]);
        return Task.FromResult(isOpen ? GameResult.Success("The door is open.") : GameResult.Failure("It is locked."));
    },
});

// When the player agreed to it
AlwaysDuoGame.TryStart("A puzzle game. You help the player. Run room.look first.");

// When the player is done. Quitting the game does this too.
AlwaysDuoGame.Stop();
```

- Nothing is reachable until you call `TryStart`. Ask the player first, because their AI can then act without asking each time.
- Offer only what the player could see or do as well. Check the arguments: they come from an AI, and the SDK does not compare them with `ArgsSchema`.
- `Execute` runs on the main thread, one action at a time. Answer within 30 seconds. After that the CLI reports `unknown`. So does an exception, without its text: return `GameResult.Failure` to tell the AI why.
- `Stop` does not end an action that is running. Until it is done, the CLI gets `busy`, also after the next `TryStart`. Make sure that every action ends.
- Turn on "Run In Background" in the Player settings. The game loses focus while the AI works on the PC, and a paused game does not answer.
- Keep an answer short. Over 1 MiB it is left out.
- What you return becomes part of the conversation and is sent to the AI's online service.

## Try it

```sh
alwaysduo game                         # about and the list of actions
echo '{"door":"red"}' | alwaysduo run door.open -
```

An AI should add the `id` from `game` after the action, so that it never acts in another game.

`alwaysduo` is the command in the skill folder: `scripts\alwaysduo.cmd` on Windows, `scripts/alwaysduo` on macOS, or `node scripts/alwaysduo.mjs`. [How the CLI and the game talk](../../skill/PROTOCOL.md#games-with-the-sdk)
