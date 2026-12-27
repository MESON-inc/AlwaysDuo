// Long edge is a ceiling, never upscale. FPS is local sampling, not AI calls.
export const presets = {
  speed:    {longEdge:640,  fps:8, recommendedIntervalMs:2000},
  balanced: {longEdge:960,  fps:5, recommendedIntervalMs:5000},
  quality:  {longEdge:1280, fps:3, recommendedIntervalMs:8000},
};

export function captureSettings(input={}) {
  const {longEdge, fps, recommendedIntervalMs} = input ?? {};
  if (!Number.isInteger(longEdge) || longEdge < 480 || longEdge > 1280 ||
      !Number.isInteger(fps) || fps < 2 || fps > 10 ||
      !Number.isInteger(recommendedIntervalMs) || recommendedIntervalMs % 1000 ||
      recommendedIntervalMs < 1000 || recommendedIntervalMs > 30000)
    return {preset:"balanced", ...presets.balanced, contextSeconds:5};
  const preset = Object.keys(presets).find(key => {
    const p = presets[key];
    return p.longEdge === longEdge && p.fps === fps && p.recommendedIntervalMs === recommendedIntervalMs;
  }) ?? "custom";
  return {preset,longEdge,fps,recommendedIntervalMs, contextSeconds:input.contextSeconds === 0 ? 0 : 5};
}

// Window titles come from other programs. Drop characters the player cannot see,
// and long blanks that could push text out of the field.
export const cleanTitle = value => value.replace(/\p{DI}/gu, "").replace(/[\p{C}\s\u2800]+/gu, " ")
  .trim().slice(0, 100).replace(/[\ud800-\udbff]$/, "");
