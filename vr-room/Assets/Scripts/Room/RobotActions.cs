using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;

namespace AlwaysDuo.Room
{
    /// <summary>
    /// What the AI can do with its body. One call carries a whole reaction and returns at once:
    /// every call costs the AI time in which it cannot talk.
    /// </summary>
    public static class RobotActions
    {
        public const string About =
            "This is your body: a small robot that sits on a sofa beside the player in a VR room. Both of you watch the game on a big screen. " +
            "The player opened this room for you, so use the body on your own while you talk and watch. " +
            "You decide what you feel. Breathing, blinking, looking around and moving with your voice happen by themselves. " +
            "Call robot.react when your feeling changes, at most once every few seconds, and never let it delay what you say. " +
            "A feeling fades within about half a minute, so you need not end it. Do not mention these calls. " +
            "This body has no eyes: to see the game, run the CLI command join first and then keep running watch, next to this room. " +
            "Only join tells you whether a window is shared with you. This room does not control the game.";

        private const float DefaultIntensity = 0.7f;
        private const float LookSeconds = 8;

        private static readonly Dictionary<string, Emotion> Emotions = Names<Emotion>();
        private static readonly Dictionary<string, Gesture> Gestures = Names<Gesture>();
        private static readonly Dictionary<string, Attention> Attentions = Names<Attention>();

        public static GameAction React(RobotReflexes robot)
        {
            return new GameAction
            {
                Id = "robot.react",
                Description = "Shows a reaction with the whole body. Every field is optional, but pass at least one. " +
                    "emotion: what you feel now. intensity: 0.3 is a hint, 1 is overwhelming. Save the top for special moments. " +
                    "gesture: one deliberate movement. look: where you look for the next seconds, auto lets the body decide.",
                ArgsSchema = new JObject
                {
                    ["type"] = "object",
                    ["properties"] = new JObject
                    {
                        ["emotion"] = OneOf(Emotions.Keys),
                        ["intensity"] = new JObject { ["type"] = "number", ["minimum"] = 0, ["maximum"] = 1, ["default"] = DefaultIntensity },
                        ["gesture"] = OneOf(Gestures.Keys),
                        ["look"] = OneOf(Attentions.Keys),
                    },
                    ["additionalProperties"] = false,
                    ["minProperties"] = 1,
                },
                Execute = args => Task.FromResult(React(robot, args)),
            };
        }

        public static GameAction State(Func<JObject> read)
        {
            return new GameAction
            {
                Id = "robot.state",
                Description = "What the body does and senses now: feeling, gesture, whether the player looks at you, whether your voice reaches the body and whether the player's big screen shows a game. It is not about what you can see: use join for that. You rarely need it.",
                Execute = _ => Task.FromResult(GameResult.Success(null, read())),
            };
        }

        public static string Name<T>(T value) where T : Enum
        {
            return Regex.Replace(value.ToString(), "(?<=.)([A-Z])", "_$1").ToLowerInvariant();
        }

        // Checks everything before it moves anything.
        private static GameResult React(RobotReflexes robot, JObject args)
        {
            string[] known = { "emotion", "intensity", "gesture", "look" };
            string unknown = args.Properties().Select(p => p.Name).FirstOrDefault(name => !known.Contains(name));
            if (unknown != null || !args.HasValues)
            {
                return GameResult.Failure("Pass at least one of: " + string.Join(", ", known));
            }

            if (!TryRead(args, "emotion", Emotions, out Emotion? emotion, out string problem) ||
                !TryRead(args, "gesture", Gestures, out Gesture? gesture, out problem) ||
                !TryRead(args, "look", Attentions, out Attention? look, out problem))
            {
                return GameResult.Failure(problem);
            }

            float intensity = DefaultIntensity;
            if (args.TryGetValue("intensity", out JToken number))
            {
                bool isNumber = number.Type == JTokenType.Float || number.Type == JTokenType.Integer;
                double value = isNumber ? (double)number : double.NaN;
                if (!(value >= 0 && value <= 1))
                {
                    return GameResult.Failure("intensity must be a number from 0 to 1");
                }

                if (emotion == null)
                {
                    return GameResult.Failure("intensity needs an emotion");
                }

                intensity = (float)value;
            }

            if (emotion != null)
            {
                robot.Feel(emotion.Value, intensity);
            }

            if (gesture != null)
            {
                robot.Do(gesture.Value);
            }

            if (look != null)
            {
                robot.LookAt(look.Value, LookSeconds);
            }

            return GameResult.Success(null);
        }

        private static bool TryRead<T>(JObject args, string field, Dictionary<string, T> names, out T? value, out string problem) where T : struct
        {
            value = null;
            problem = null;
            if (!args.TryGetValue(field, out JToken token))
            {
                return true;
            }

            if (token.Type == JTokenType.String && names.TryGetValue((string)token, out T found))
            {
                value = found;
                return true;
            }

            problem = field + " must be one of: " + string.Join(", ", names.Keys);
            return false;
        }

        private static Dictionary<string, T> Names<T>() where T : Enum
        {
            return Enum.GetValues(typeof(T)).Cast<T>().ToDictionary(Name);
        }

        private static JObject OneOf(IEnumerable<string> names)
        {
            return new JObject { ["type"] = "string", ["enum"] = new JArray(names) };
        }
    }
}
