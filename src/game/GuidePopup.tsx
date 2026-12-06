import { useEffect } from "react";

/**
 * The field guide (static/guide.html, built by `npm run guide`) shown over the
 * game. Opens from the start screen's Guide button or H while riding.
 */
export function GuidePopup({
  onClose,
  section,
  onReplayWelcome,
}: {
  onClose: () => void;
  section?: string;
  /** Show the first-ride welcome (controls and coach) again. */
  onReplayWelcome?: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="absolute inset-0 z-50 flex items-stretch justify-center bg-black/60 p-2 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Field guide"
      onClick={onClose}
    >
      <div
        className="relative flex w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-[#eef0ec] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-black/10 bg-[#25231e] px-4 py-2 text-stone-100">
          <span className="text-sm font-semibold">Field guide</span>
          <a href={`/guide.html${section ? `#${section}` : ""}`} target="_blank" rel="noreferrer" className="text-xs text-stone-400 hover:text-stone-200">
            Open in a new tab
          </a>
          {onReplayWelcome && (
            <button onClick={onReplayWelcome} className="text-xs text-amber-400 hover:text-amber-300">
              Show the welcome again
            </button>
          )}
          <button
            onClick={onClose}
            className="ml-auto rounded-full bg-stone-700 px-3 py-1 text-sm hover:bg-stone-600"
            aria-label="Close the guide"
          >
            Close ✕
          </button>
        </div>
        <iframe title="Field guide" src={`/guide.html${section ? `#${section}` : ""}`} className="h-full w-full flex-1 border-0" />
      </div>
    </div>
  );
}
