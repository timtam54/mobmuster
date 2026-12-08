import { useEffect } from "react";

export type OnboardStep = "ride" | "coach";

const SEEN_KEY = "muster-onboarded";

/** Whether this browser has already been shown the welcome steps. */
export function onboardingSeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

export function markOnboardingSeen(): void {
  try {
    localStorage.setItem(SEEN_KEY, "1");
  } catch {
    // Private browsing: it'll show again next visit.
  }
}

/**
 * The two welcome cards shown before the first ride: how to ride, then the
 * coach switch. The cursor is still free here (the mouse only locks for
 * looking once riding starts), so the buttons can be clicked; Enter works too.
 */
export function Onboarding({
  step,
  touch,
  rider,
  onNext,
}: {
  step: OnboardStep;
  touch: boolean;
  rider: string;
  onNext: () => void;
}) {
  const bike = rider === "bike";
  const foot = rider === "foot";
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onNext();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onNext]);

  if (step === "ride") {
    return (
      <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/40 p-4">
        <div className="w-[min(92vw,440px)] rounded-2xl bg-[#25231e]/95 p-6 text-stone-100 shadow-2xl">
          <div className="text-xs font-semibold uppercase tracking-wider text-amber-400">Step 1 of 2</div>
          <h2 className="mt-1 text-xl font-semibold">How to ride</h2>
          {touch ? (
            <ul className="mt-4 space-y-2 text-sm leading-6 text-stone-200">
              <li>
                <b>Left thumb:</b> push up to go, pull back to slow down, left or right to steer.
              </li>
              <li>
                <b>Drag</b> anywhere else to look around.
              </li>
              <li>
                <b>Tap Gate</b> top-left for a view from above of you and the gate.
              </li>
              <li>
                <b>❚❚</b> top-right pauses.
              </li>
            </ul>
          ) : (
            <div className="mt-4 flex items-center gap-5">
              <div className="grid shrink-0 grid-cols-3 gap-1 text-center">
                <span />
                <Key>↑</Key>
                <span />
                <Key>←</Key>
                <Key>↓</Key>
                <Key>→</Key>
              </div>
              <ul className="space-y-1.5 text-sm leading-5 text-stone-200">
                <li>
                  <b>↑</b> {bike ? "Throttle" : foot ? "Walk" : "Go faster"} · <b>↓</b>{" "}
                  {bike ? "Brake" : foot ? "Step back" : "Slow down"}
                </li>
                {foot && (
                  <li>
                    <b>Shift</b> + <b>↑</b> Run
                  </li>
                )}
                <li>
                  <b>← →</b> Steer
                </li>
                <li>
                  <b>Mouse</b> Look around. Your view turns back to the front after a few seconds.
                </li>
                <li>
                  <b>G</b> View from above: you, the gate and the mobs.
                </li>
                <li>
                  <b>Esc</b> Pause and get your mouse pointer back.
                </li>
              </ul>
            </div>
          )}
          <p className="mt-4 rounded-lg bg-black/25 px-3 py-2 text-xs leading-5 text-stone-300">
            Too easy or too hard? On the start screen, <b>Muster setup</b> changes the mob size, timber and yards, and{" "}
            <b>Herd settings</b> (the /debug page) lets you tune how flighty, unsettled or hard to muster the cattle are.
            Your settings are saved.
          </p>
          <button
            onClick={onNext}
            className="mt-4 w-full rounded-full bg-amber-500 py-2.5 font-semibold text-black hover:bg-amber-400"
          >
            OK
          </button>
        </div>
      </div>
    );
  }

  // Step 2 sits just above the coach switch (bottom-right), which is highlighted.
  return (
    <div className="absolute inset-0 z-30 bg-black/40">
      <div
        className="absolute bottom-16 right-3 w-[min(92vw,400px)] rounded-2xl bg-[#25231e]/95 p-6 text-stone-100 shadow-2xl"
        style={{ marginBottom: "env(safe-area-inset-bottom, 0px)", marginRight: "env(safe-area-inset-right, 0px)" }}
      >
        <div className="text-xs font-semibold uppercase tracking-wider text-amber-400">Step 2 of 2</div>
        <h2 className="mt-1 text-xl font-semibold">Your coach</h2>
        <p className="mt-2 text-sm leading-6 text-stone-300">
          The switch at the bottom-right sets how Clancy coaches you while you ride. Change it any time
          {touch ? " by tapping it" : " with its key"}.
        </p>
        <dl className="mt-3 space-y-2 text-sm leading-5">
          <Option k="O" name="Off" touch={touch}>
            No coaching. Just you and the mob.
          </Option>
          <Option k="T" name="Tips" touch={touch}>
            Tips appear on screen when something needs doing.
          </Option>
          <Option k="V" name="Voice" touch={touch}>
            Clancy says the tips out loud too. Best for learning.
          </Option>
        </dl>
        <button
          onClick={onNext}
          className="mt-6 w-full rounded-full bg-amber-500 py-2.5 font-semibold text-black hover:bg-amber-400"
        >
          OK, let's ride
        </button>
        {/* Pointer down at the switch. */}
        <span
          aria-hidden
          className="absolute -bottom-2 right-16 h-4 w-4 rotate-45 bg-[#25231e]/95"
        />
      </div>
    </div>
  );
}

function Option({ k, name, touch, children }: { k: string; name: string; touch: boolean; children: string }) {
  return (
    <div className="flex items-start gap-3">
      <dt className="flex w-20 shrink-0 items-center gap-2 font-semibold text-amber-300">
        {!touch && <Key small>{k}</Key>}
        {name}
      </dt>
      <dd className="text-stone-200">{children}</dd>
    </div>
  );
}

function Key({ children, small }: { children: string; small?: boolean }) {
  return (
    <kbd
      className={`flex items-center justify-center rounded-md border border-stone-500 bg-stone-800 font-semibold text-stone-100 shadow-[0_2px_0_#000] ${
        small ? "h-6 w-6 text-xs" : "h-9 w-9 text-base"
      }`}
    >
      {children}
    </kbd>
  );
}
