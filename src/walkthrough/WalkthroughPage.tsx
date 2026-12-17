import { useEffect, useState } from "react";
import MusterWalkthrough from "./MusterWalkthrough";
import type { WalkthroughDevice } from "./useWalkthroughDevice";

/**
 * /walkthrough: the trainer's walkthrough, playing like a screen recording. A computer plays the
 * computer version, with a Phone / Computer toggle to see the phone one; a phone plays the phone
 * version (no toggle). ?play=1 starts it straight away, full screen; ?step=N starts at a step.
 */
export default function WalkthroughPage() {
  const [wide, setWide] = useState(() => window.matchMedia("(min-width: 768px)").matches);
  const [device, setDevice] = useState<WalkthroughDevice>("auto");
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const on = () => setWide(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const autoStart = new URLSearchParams(window.location.search).get("play") === "1";
  const phone = device === "phone" || (!wide && device === "auto");
  return (
    <div className="min-h-screen bg-[#1f1e1a] px-4 py-6 font-sans text-stone-100">
      <div className={`mx-auto ${phone ? "max-w-md" : "max-w-5xl"}`}>
        <a href="/" className="rounded-full bg-amber-500 px-3 py-1.5 text-sm font-semibold text-black hover:bg-amber-400">
          ← Back to the game
        </a>
        <h1 className="mt-5 text-2xl font-semibold">How the mustering trainer works</h1>
        <p className="mt-1 text-sm text-stone-400">
          Riding and Clancy's coaching, the skill exercises, watching your muster back, Clancy's videos, and riding in a VR headset.
        </p>
        {wide && (
          <div className="mt-4 flex gap-1" role="radiogroup" aria-label="Show it on">
            {(["browser", "phone"] as const).map((d) => (
              <button
                key={d}
                role="radio"
                aria-checked={(device === "auto" ? "browser" : device) === d}
                onClick={() => setDevice(d)}
                className={`rounded-full px-3 py-1 text-sm ${(device === "auto" ? "browser" : device) === d ? "bg-amber-500 text-black" : "bg-stone-700 hover:bg-stone-600"}`}
              >
                {d === "browser" ? "Computer" : "Phone"}
              </button>
            ))}
          </div>
        )}
        <div className="mt-4">
          <MusterWalkthrough key={device} device={device} autoStart={autoStart} />
        </div>
      </div>
    </div>
  );
}
