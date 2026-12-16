import { useEffect, useState } from "react";
import { chooseUser, listUsers, PEOPLE } from "./profile";

/**
 * "Who's riding?" (like choosing a profile on Netflix): shown on the game and the herd settings page
 * until someone is picked. Their settings then load from the server and save back as they change.
 */
export function WhoPicker({ onSkip }: { onSkip: () => void }) {
  const [names, setNames] = useState<string[]>(PEOPLE);
  const [online, setOnline] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    listUsers().then((n) => {
      if (!live) return;
      setOnline(n.length > 0);
      if (n.length) setNames(n);
    });
    return () => {
      live = false;
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#15130f]/95 font-sans text-stone-100">
      <div className="w-[min(92vw,560px)] text-center">
        <h1 className="text-3xl font-semibold">Who's riding?</h1>
        <p className="mt-2 text-sm text-stone-400">Your herd settings and choices follow you to any device.</p>
        <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {names.map((name) => (
            <button
              key={name}
              disabled={busy !== null}
              onClick={() => {
                setBusy(name);
                void chooseUser(name);
              }}
              className="group flex flex-col items-center gap-2 rounded-xl p-3 hover:bg-white/10 disabled:opacity-60"
            >
              <span className="flex h-24 w-24 items-center justify-center rounded-xl bg-amber-500 text-4xl font-bold text-black ring-amber-300 group-hover:ring-4">
                {name[0]}
              </span>
              <span className="font-semibold">{busy === name ? "Loading…" : name}</span>
            </button>
          ))}
        </div>
        {online === false && (
          <p className="mt-6 text-xs text-amber-300/80">
            Can't reach the settings server just now: your choice is remembered on this device, and your settings
            will save to your name once it's back.
          </p>
        )}
        <button onClick={onSkip} className="mt-6 text-sm text-stone-400 hover:text-stone-200">
          Skip (keep settings on this device only)
        </button>
      </div>
    </div>
  );
}
