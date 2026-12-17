import { useEffect } from "react";

/**
 * A help page (built by `npm run guide`) shown over the app: the game's Help
 * (static/guide.html), or the herd settings page's help (static/herd-guide.html).
 */
export function GuidePopup({
  onClose,
  section,
  onReplayWelcome,
  page = "/guide.html",
  title = "Help",
}: {
  onClose: () => void;
  section?: string;
  page?: string;
  title?: string;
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
      className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/60 p-2 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="relative flex w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-[#eef0ec] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-black/10 bg-[#25231e] px-4 py-2 text-stone-100">
          <span className="text-sm font-semibold">{title}</span>
          <a href={`${page}${section ? `#${section}` : ""}`} target="_blank" rel="noreferrer" className="text-xs text-stone-400 hover:text-stone-200">
            Open in a new tab
          </a>
          <a href="/walkthrough?play=1" target="_top" className="text-xs font-semibold text-amber-400 hover:text-amber-300">
            ▶ Play the walkthrough
          </a>
          {onReplayWelcome && (
            <button onClick={onReplayWelcome} className="text-xs text-amber-400 hover:text-amber-300">
              Show the welcome again
            </button>
          )}
          <button
            onClick={onClose}
            className="ml-auto rounded-full bg-stone-700 px-3 py-1 text-sm hover:bg-stone-600"
            aria-label="Close"
          >
            Close ✕
          </button>
        </div>
        <iframe title={title} src={`${page}${section ? `#${section}` : ""}`} className="h-full w-full flex-1 border-0" />
      </div>
    </div>
  );
}
