# AlwaysDuo Room

A VR room in which your AI sits beside you as a robot while you play. The window of your PC game hangs on a big curved screen. You talk to the AI as always, and it moves its robot with the AlwaysDuo CLI.

This is a first version to try the experience on one PC: Windows, a Meta Quest with Link, and dots in the ChatGPT desktop app. [How to try it (Japanese)](MANUAL_CHECK.ja.md)

## Who does what

| Part | Role |
| --- | --- |
| The AI (`robot.react`) | The brain. Decides what it feels and how strongly, deliberate gestures, and where to look |
| `Assets/Scripts/Reflexes` | The spinal cord. Turns feelings into movement and never stops: breathing, blinking, glances, and moving with the voice. No Unity in it |
| `Assets/Scripts/Room` | The room, the screen, the robot's body, VR and the controls on the PC screen. `IRobotBody` takes another robot |
| `Native/VoiceTap` | How loud the AI's app is. Only the level is read, no audio is kept |
| `Native/WindowTap` | The picture of the chosen window for the big screen. It stays in this app |

The AI sees the game through window sharing in the AlwaysDuo app, not through this room. The room never controls the game.

## Build and test

Unity 6000.3.15f1. Everything runs in batch mode, from this folder:

```sh
Unity -batchmode -quit -nographics -projectPath . -executeMethod AlwaysDuo.Room.RoomBuild.Build    # Build/AlwaysDuoRoom.exe
Unity -batchmode -quit -projectPath . -executeMethod AlwaysDuo.Room.RoomBuild.Preview              # Pictures in Build/preview
dotnet run --project Tests                # The reflexes, without Unity
node --test Tests/room.test.mjs           # The built app with the real CLI and a real window
```

`RoomBuild.Setup` writes the scene and the project settings again. The DLLs are in the repository. [Native/CMakeLists.txt](Native/CMakeLists.txt) says how to build them, and `voicetap_test.exe` checks the one for the voice.
