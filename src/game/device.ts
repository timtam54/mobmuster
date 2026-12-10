/**
 * A phone or tablet (touch is the main input), checked once at load.
 * Add ?touch=1 to the URL to try the touch controls on a computer (?touch=0 to force them off).
 */
const forced = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("touch") : null;

export const IS_TOUCH =
  forced !== null
    ? forced === "1"
    : typeof window !== "undefined" &&
      (window.matchMedia?.("(pointer: coarse)").matches || "ontouchstart" in window || navigator.maxTouchPoints > 0) &&
      !window.matchMedia?.("(pointer: fine)").matches;

/** Can this browser draw 3D (WebGL2)? False if graphics acceleration is off or the GPU has crashed. */
export const HAS_WEBGL: boolean = (() => {
  if (typeof document === "undefined") return true;
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
})();
