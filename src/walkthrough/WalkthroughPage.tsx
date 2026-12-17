import MusterWalkthrough from "./MusterWalkthrough";

/**
 * /demo (and /walkthrough): the trainer's walkthrough, playing like a screen recording. Computer only:
 * the trainer is for a VR headset, or a computer without one (not phones). ?play=1 starts it straight
 * away, full screen; ?step=N starts at a step.
 */
export default function WalkthroughPage() {
  const autoStart = new URLSearchParams(window.location.search).get("play") === "1";
  return (
    <div className="min-h-screen bg-[#1f1e1a] px-4 py-6 font-sans text-stone-100">
      <div className="mx-auto max-w-5xl">
        <a href="/" className="rounded-full bg-amber-500 px-3 py-1.5 text-sm font-semibold text-black hover:bg-amber-400">
          ← Back to the game
        </a>
        <h1 className="mt-5 text-2xl font-semibold">How the mustering trainer works</h1>
        <p className="mt-1 text-sm text-stone-400">
          Riding and Clancy's coaching, the skill exercises, watching your muster back, herd settings and habits, Clancy's
          videos, and riding in a VR headset.
        </p>
        <div className="mt-4">
          <MusterWalkthrough device="browser" autoStart={autoStart} />
        </div>
      </div>
    </div>
  );
}
