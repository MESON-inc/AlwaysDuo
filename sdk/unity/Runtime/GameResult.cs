using Newtonsoft.Json.Linq;

namespace AlwaysDuo
{
    /// <summary>What the AI gets back from an action.</summary>
    public sealed class GameResult
    {
        public bool IsSuccess { get; }
        public string Message { get; }
        public JObject Data { get; }

        private GameResult(bool isSuccess, string message, JObject data)
        {
            IsSuccess = isSuccess;
            Message = message;
            Data = (JObject)data?.DeepClone(); // The game may go on changing its own object.
        }

        public static GameResult Success(string message, JObject data = null)
        {
            return new GameResult(true, message, data);
        }

        /// <summary>The game refused. Say why, so that the AI can correct itself.</summary>
        public static GameResult Failure(string message)
        {
            return new GameResult(false, message, null);
        }
    }
}
