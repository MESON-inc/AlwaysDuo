using System;
using System.Collections.Concurrent;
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
GameServer Start() => new GameServer("Test", "", actions, main, e => Console.WriteLine("error " + e.Message));
GameServer server = Start();
Console.WriteLine("ready");
new Thread(() =>
{
    while (Console.ReadLine() is string command)
    {
        main.Post(_ =>
        {
            if (command == "restart") { server.Dispose(); server = Start(); }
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
