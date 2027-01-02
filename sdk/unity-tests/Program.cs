using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using AlwaysDuo;
using Newtonsoft.Json.Linq;

// A game without Unity for app/test/sdk.test.mjs. Runs one command per line of standard input on its main thread.
var main = new MainThread();
SynchronizationContext.SetSynchronizationContext(main);
var actions = new ActionList();
int calls = 0, active = 0, most = 0;
void Add(string id, Func<JObject, Task<GameResult>> execute) => actions.Register(new GameAction { Id = id, Execute = execute });
Add("echo", args => Task.FromResult(GameResult.Success((string)args["text"])));
Add("count", args => Task.FromResult(GameResult.Success(null, new JObject { ["calls"] = calls, ["most"] = most, ["id"] = 9007199254740993 })));
Add("break", args => { calls++; throw new Exception("PRIVATE"); });
Add("big", args => Task.FromResult(GameResult.Success(new string('x', 1100000))));
Add("slow", async args =>
{
    most = Math.Max(most, ++active);
    Console.WriteLine("slow");
    await Task.Delay(1500);
    active--;
    return GameResult.Success("done");
});
var player = new TelemetryPlayer();
int frame = 0;
var values = new Dictionary<string, StateValue> {
    ["frame.counter"] = new StateValue { Id = "frame.counter", Read = () => frame, Label = "Frame" }
};
GameTelemetry telemetry = null;
GameServer Start()
{
    telemetry = new GameTelemetry(values, () => frame, obj => ((TelemetryPlayer)obj).Active, message => Console.WriteLine("warning " + message));
    telemetry.Bind(player);
    telemetry.Bind(player);
    return new GameServer("Test", "", actions, main, e => Console.WriteLine("error " + e.Message), telemetry);
}
GameServer server = Start();
Console.WriteLine("ready");
new Thread(() =>
{
    while (Console.ReadLine() is string command)
    {
        main.Post(_ =>
        {
            if (command == "restart") { server.Dispose(); server = Start(); }
            if (command == "stop") server.Dispose();
            if (command.StartsWith("score ")) { frame++; player.Score = int.Parse(command.Substring(6)); }
            if (command == "fall") { frame++; player.Fall(); }
            if (command == "burst") for (int i = 0; i < 35; i++) { frame++; player.Fall(); }
            if (command == "disable") player.Active = false;
            if (command == "enable") player.Active = true;
            if (command == "unbind") telemetry.RemoveWhere(obj => ReferenceEquals(obj, player));
            if (command == "bind") telemetry.Bind(player);
            if (command == "manual") telemetry.Emit("checkpoint.reached", "A");
            if (command == "picture")
            {
                frame++;
                long seq = telemetry.Emit("picture", "test");
                byte[] jpeg = { 255, 216, 1, 2, 255, 217 };
                if (telemetry.AttachImage(seq, frame+1, jpeg, 32, 32)) throw new Exception("Accepted wrong frame");
                if (!telemetry.AttachImage(seq, frame, jpeg, 32, 32)) throw new Exception("Expected valid frame");
                jpeg[2] = 99; // stored bytes must be immutable
            }
            if (command == "offthread") Task.Run(() => player.Fall()).GetAwaiter().GetResult();
            Console.WriteLine(command);
            if (command == "sleep") { Thread.Sleep(7000); actions.Unregister("echo"); }
        }, null);
    }
    main.Post(_ => { server.Dispose(); Environment.Exit(0); }, null);
}).Start();
main.Run();

internal sealed class MainThread : SynchronizationContext
{
    private readonly BlockingCollection<Action> _queue = new BlockingCollection<Action>();
    public override void Post(SendOrPostCallback d, object state) => _queue.Add(() => d(state));
    public void Run() { foreach (Action action in _queue.GetConsumingEnumerable()) action(); }
}


internal sealed class TelemetryPlayer
{
    [GameState("Score", Id = "score", Unit = "points")] public int Score { get; set; }
    [GameState("Height", Unit = "m")] private float Height => 2.5f;
    public string Secret => "not-shared";
    [GameState] private string Unsupported => throw new Exception("private error");
    [GameEvent("Fall", Id = "player.fell")] private event Action<int> Fell;
    public bool Active = true;
    public void Fall() => Fell?.Invoke(Score);
}
