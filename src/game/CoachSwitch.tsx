export type CoachMode = "off" | "tips" | "voice";

export const COACH_MODES: { id: CoachMode; key: string; label: string; full: string }[] = [
  { id: "off", key: "O", label: "Off", full: "No coach (O)" },
  { id: "tips", key: "T", label: "Tips", full: "Coach tips on screen, text only (T)" },
  { id: "voice", key: "V", label: "Voice", full: "Clancy coaches you out loud, with the tips on screen (V)" },
];

/**
 * Bottom-right three-way switch for the coach. Each option shows its shortcut
 * key, since the mouse is locked for looking while riding.
 */
export function CoachSwitch({
  mode,
  onChange,
  showKeys,
  highlight,
}: {
  mode: CoachMode;
  onChange: (m: CoachMode) => void;
  showKeys: boolean;
  highlight?: boolean;
}) {
  return (
    <div
      className={`absolute bottom-3 right-3 flex items-center gap-1 rounded-full bg-black/55 p-1 pl-3 text-xs text-stone-300 shadow-lg backdrop-blur-sm ${
        highlight ? "z-40 ring-2 ring-amber-400" : "z-20"
      }`}
      style={{ marginBottom: "env(safe-area-inset-bottom, 0px)", marginRight: "env(safe-area-inset-right, 0px)" }}
      role="radiogroup"
      aria-label="Coach"
    >
      <span className="mr-1 font-semibold uppercase tracking-wider text-amber-400">Coach</span>
      {COACH_MODES.map((m) => (
        <button
          key={m.id}
          role="radio"
          aria-checked={mode === m.id}
          aria-keyshortcuts={m.key}
          title={m.full}
          onClick={() => onChange(m.id)}
          className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 font-semibold transition-colors ${
            mode === m.id ? "bg-amber-500 text-black" : "text-stone-300 hover:bg-white/10"
          }`}
        >
          {m.label}
          {showKeys && (
            <kbd
              className={`rounded px-1 text-[10px] leading-4 ${
                mode === m.id ? "bg-black/20 text-black/70" : "bg-white/10 text-stone-400"
              }`}
            >
              {m.key}
            </kbd>
          )}
        </button>
      ))}
    </div>
  );
}
