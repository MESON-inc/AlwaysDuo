# How the app and the skill talk

The app (publisher) and the CLI in the skill run on the same PC as the same user.
The CLI is short-lived: every command connects, asks, prints one JSON object and exits.

## Files

Selecting the skill or CLI creates `~/.alwaysduo/sessions/window-SESSION/`. `ALWAYSDUO_SESSIONS` changes the parent folder. It is meant for tests: choose a folder only this user can open.

| File | Content |
| --- | --- |
| `ipc-v1` | Port on `127.0.0.1`, chosen by the system |
| `access.key` | 64 hex characters, new for every session. Never print or log it |

The folder is private to the user (mode 0700, or an ACL with only the current SID on Windows).
Both files are removed when sharing stops, or at the next start if the app was killed. Other programs of the same user are trusted.

The CLI saves pictures in `.client/images` and removes its own files older than 15 minutes at the next capture.
`share-diagnostics.jsonl` holds the time, a reason code and a failure count. It never holds pictures, titles or paths.

## Dedicated connections

Cloud sharing reads one in-memory session and exposes no IPC endpoint. Local stdio MCP publishes only `ipc-v1`. Its per-window credential is HMAC-SHA256 of the UTF-8 string `AD1 window-SESSION` with the client profile key decoded from hex, encoded as lowercase hex. The CLI skips those endpoints. Dedicated MCP skips CLI endpoints and returns inline JPEGs with no image cache. A stopped session accepts no new reads.

## Requests

One request per connection: `AD1 KEY COMMAND [ARGS]` and a line feed, up to 200 bytes.
The reply is a 4-byte big-endian length and the payload. Length 0 means unavailable.
A wrong key closes the connection without a reply.

`VIEWER`, `TICKET`, `NONCE` and `ID` are 32 hex characters made by the CLI.

| Command | Effect |
| --- | --- |
| `state` | Session as JSON (`alwaysduo.play/1`) |
| `look`, `detail` | Ask for a new picture. `detail` allows up to 1280 px once |
| `image FRAME` | JPEG of that frame |
| `replay ID MS` | Ask for a sheet of up to 9 frames, then `image replay-ID`. `busy` while another one is being made |
| `attach VIEWER`, `current`, `leave VIEWER` | Change, read or release the one active viewer |
| `watch TICKET VIEWER` | Start a watch. It cancels the previous one. `cancelled` if VIEWER is not the active one |
| `check TICKET VIEWER` | `ok` or `cancelled`. `-` checks the viewer only |
| `next VIEWER TICKET` | When the next capture is due, as JSON, or `cancelled` |
| `latest VIEWER TICKET NONCE` | `pending`, `expired`, `cancelled`, or a fresh capture |
| `received VIEWER [TICKET NONCE]` | The picture was saved. Returns the interval in ms, `cancelled` or `expired` |
| `image_error` | Saving failed. Goes to the diagnostics |

A fresh capture is a 4-byte JSON length, the JSON and the JPEG.

## Games with the SDK

A game with the [Unity SDK](../sdk/unity/README.md) opens its own endpoint, without the app. It uses the same two files in `~/.alwaysduo/sessions/game-SESSION/`, which is private in the same way. The SDK removes them when the game stops sharing, and at the next start if the game was killed. The CLI reaches it with `game` and `run` only. The dedicated MCP and the cloud do not.

Key, request line and reply have the format above. `run` is followed by the arguments.

| Command | Effect |
| --- | --- |
| `state` | `protocol` (`alwaysduo.game/1`), `session`, `game`, `about` and `actions` (`id`, `description`, `argsSchema`) as JSON |
| `run ACTION SIZE` | Followed by SIZE bytes of UTF-8 JSON, up to 256 KiB, 0 for no arguments. Returns `status`, `message` and `result` as JSON, up to 1 MiB. A longer answer is left out, and `message` says so |

| `status` | Meaning |
| --- | --- |
| `ok`, `failed` | The action ran. `failed` is the refusal of the game |
| `unknown` | An error in the game ended the action. It may have run in part. The text of the error is only in the log of the game |
| `unknown_action`, `invalid_args` | Nothing was run |
| `busy` | Another action is running. Nothing was run or queued. The CLI asks again for 15 seconds |
| `not_responding` | The main thread did not start the action within 5 seconds. It will not run later |

The CLI waits 30 seconds for `run` and never repeats it after sending. It reports `unknown` if no answer came.

## Freshness

`watch` without seconds never presents an old picture as the current one.
It waits first and captures afterwards, so nothing is queued while the AI is thinking.
A picture is accepted if it is at most 500 ms old when it is received, saved and confirmed.
Otherwise the CLI asks once more, then returns `image: null` and `imageError: "stale_capture"`.
`watchTiming` in the result shows each step as Unix time in milliseconds.

### SDK telemetry extension (local AD1)

A game advertising `telemetry: true` in its `state` response also supports these
authenticated one-request-per-connection operations. The existing action and
window commands are unchanged. Older games without the flag return
`not_supported` through the CLI without sending these commands.

| Request | Reply |
|---|---|
| `snapshot` | `status: live`, `state: {at, frame, values}`, current `cursor`, empty `events`; starts at the current sequence |
| `events CURSOR SECONDS` | Cursor in the same session; waits 1–30 seconds, returns `event` immediately on a newer event, or `tick` with fresh state |
| `event-image SEQ` | `ok`, event seq, bounded JPEG metadata and Base64 data **only** if the game attached that exact event frame; otherwise `unavailable` |

The CLI commands are `game-state ID`, `game-watch ID CURSOR [1..30]`, and
`game-look ID EVENT_SEQ`. The CLI requires the session ID, preserves the event
cursor, and writes an attached JPEG to its existing private local image gallery
(removing the Base64 from the printed output). State and event values are
explicitly shared scalars: `{source,id,label,unit,value}`; at most 16, with
length limits. `at` is Unix milliseconds and `frame` is the game's capture-frame
number. Event entries have `seq,type,detail,source,at,frame,state,image`
where `state` is the snapshot at emission time and `image` is null unless
the game supplied an exact-frame attachment. The top-level state is current;
it is not the event snapshot. The bounded queue keeps the last 32 events;
`missed` is the count of newer events no longer retained. Up to eight JPEGs
(max 512 KiB each) are kept in memory. A missing image is never substituted
with a current screen or replay image. A stale cursor above the current sequence
returns `invalid_cursor`; a different/restarted game requires a new ID and
snapshot. A paused Unity thread may return `not_responding`. Stop closes all
active waits, removes the endpoint and discards telemetry and images.
The SDK does not stream automatically into MCP/Cloudflare.
