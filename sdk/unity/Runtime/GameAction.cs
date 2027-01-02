using System;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;

namespace AlwaysDuo
{
    /// <summary>
    /// Something the player's AI may do or read in the game. Offer only what the player
    /// could see or do as well: no hidden information, no way around the rules.
    /// </summary>
    public sealed class GameAction
    {
        /// <summary>Lowercase letters, digits, ".", "_" and "-", up to 64 characters.</summary>
        public string Id { get; set; }

        /// <summary>Tells the AI when to use this and what it does.</summary>
        public string Description { get; set; }

        /// <summary>JSON Schema of the arguments. Leave it out if there are none. The SDK does not validate arguments.</summary>
        public JObject ArgsSchema { get; set; }

        /// <summary>Runs on the main thread, one at a time. Treat the arguments as untrusted input.</summary>
        public Func<JObject, Task<GameResult>> Execute { get; set; }
    }
}
