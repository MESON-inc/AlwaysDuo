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

## Share game state and events (optional)

The same player-approved local session can expose gameplay state without requiring
the AI to execute an action. Annotate only the values and events the player is
allowed to know. Ordinary value changes are silent; events intentionally wake an
event wait. The SDK binds marked scene components when sharing starts and when a
scene loads. For a component spawned later, call `AlwaysDuoGame.Bind(this)` before
its first event. Disable/unbind it when no longer relevant.

```csharp
using System;
using AlwaysDuo;
using UnityEngine;

public sealed class RideState : MonoBehaviour
{
    [GameState("Height", Unit = "cm", Id = "height")] public int HeightCm;
    [GameState("Falls", Id = "falls")] private int fallCount;
    [GameEvent("Player fell", Id = "player.fell")] public event Action<int> Fell;

    // Called by the game when a fall occurs, after updating its state.
    public void OnFall()
    {
        fallCount++;
        Fell?.Invoke(fallCount);
    }
}
```

For non-component values, register a lightweight read-only scalar getter with
`AlwaysDuoGame.RegisterState("section", () => currentSection, "Section")`.
Remove it with `UnregisterState`. To emit a manual event after updating the
game, call `AlwaysDuoGame.Emit("checkpoint.reached", "Clock plaza")`.
All registration, binding and event emission must occur on Unity's main thread.
A field or property must be a scalar (number, bool, string, char or enum).
Supported event signatures are `Action`, and `Action<T>` for int, long, float,
double, bool and string. Values carry a source number, ID, label, unit and
bounded string representation. At most 16 values and the most recent 32 events
are held, in memory only. Do not register secrets, personal information or
getters with side effects. There is no automatic action on a state change.

```sh
alwaysduo game                         # telemetry: true on a supporting SDK
alwaysduo game-state game-SESSION       # current state, cursor (start at now)
alwaysduo game-watch game-SESSION 0 5   # use the returned cursor, not a guessed 0
alwaysduo game-look game-SESSION 18     # only if the game attached that exact event image
```

`game-watch` returns immediately on a new event, otherwise with a fresh state
after its 1–30 second wait. Repeat using the returned cursor on the same game
ID. The event includes a frame number, timestamp and the point-in-time state,
while the top-level state is fresh when the response is made. If the history
overflows, `missed` reports how many events were lost. `game-state` intentionally
starts at the current cursor, rather than replaying old events.

**Optional event images.** The SDK does not start a screen capture or expose any
extra image merely because an event occurred. A game that has obtained the
player's separate permission to capture game output must call
`TryStart(..., allowEventImages: true)` (default false). It may then attach an
exact-frame JPEG from its own capture pipeline: keep `AlwaysDuoGame.SessionId`
and the sequence returned from `Emit`, then call
`AlwaysDuoGame.AttachEventImage(sessionId, seq, capturedFrame, jpeg, width, height)`
on the main thread. The session ID prevents a late capture from crossing a restart. Use the frame at capture time, not the frame
when an asynchronous readback finishes. The SDK rejects a mismatched session or frame,
an unknown/evicted event, or an image above 512 KiB / 1280 px long edge.
Up to eight event images are kept. A missing or evicted image is not a current
screen image: `game-look` returns unavailable. The desktop window replay remains
independent and is not treated as synchronized SDK event footage. No automatic
SDK capture, replay-buffer duplicating the app, Hub or MCP changes are included.

All telemetry and event attachments disappear on `Stop`, as do action access and
the session ID. Stopping the *window* share alone does not stop this game endpoint.
