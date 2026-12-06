import { useEffect, useState } from "react";
import { IS_TOUCH } from "./device";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const DISMISS_KEY = "muster-install-dismissed";

function wasDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Registers the service worker and invites phone users to put the app on
 * their home screen. Android Chrome gets an Install button; iPhone gets the
 * Share → Add to Home Screen steps (Safari has no install event). Hidden once
 * installed or dismissed.
 */
export function InstallPrompt({ visible }: { visible: boolean }) {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [mode, setMode] = useState<"hidden" | "button" | "ios">("hidden");

  useEffect(() => {
    // Production only: in dev a cached copy would hide code changes.
    if (import.meta.env.PROD && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {});
    }

    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      window.matchMedia("(display-mode: fullscreen)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (standalone || wasDismissed()) return;

    const onPrompt = (e: Event) => {
      e.preventDefault(); // show our own popup instead of the browser's mini-bar
      setDeferred(e as BeforeInstallPromptEvent);
      setMode("button");
    };
    const onInstalled = () => setMode("hidden");
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);

    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const timer = isIos ? window.setTimeout(() => setMode("ios"), 2500) : undefined;

    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  function dismiss() {
    setMode("hidden");
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // Private browsing: it'll ask again next visit.
    }
  }

  async function install() {
    if (!deferred) return;
    await deferred.prompt();
    const { outcome } = await deferred.userChoice;
    if (outcome === "accepted") setMode("hidden");
    setDeferred(null);
  }

  // Phones and tablets only, in either orientation (a sideways phone is wider
  // than a "mobile" breakpoint). On a computer the address bar's install icon is enough.
  if (mode === "hidden" || !visible || !IS_TOUCH) return null;

  return (
    <div
      className="absolute bottom-3 right-3 z-40 w-[min(calc(100vw-1.5rem),20rem)] rounded-2xl bg-[#1c130d]/95 p-4 text-stone-100 shadow-2xl ring-1 ring-amber-500/30"
      style={{ marginBottom: "env(safe-area-inset-bottom, 0px)", marginRight: "env(safe-area-inset-right, 0px)" }}
    >
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss"
        className="absolute right-2 top-2 rounded-full px-2 py-0.5 text-stone-400 hover:bg-white/10"
      >
        ✕
      </button>
      <div className="flex items-center gap-3 pr-6">
        <img src="/icons/icon-192.png" alt="" width={48} height={48} className="h-12 w-12 shrink-0 rounded-xl" />
        <div>
          <div className="font-semibold">Install Mustering</div>
          <div className="text-xs text-stone-400">Opens full screen from your home screen, like an app.</div>
        </div>
      </div>
      {mode === "button" ? (
        <button
          type="button"
          onClick={install}
          className="mt-3 w-full rounded-full bg-amber-500 py-2 font-semibold text-black hover:bg-amber-400"
        >
          Install
        </button>
      ) : (
        <p className="mt-3 text-sm text-stone-200">
          Tap <b>Share</b> <span aria-hidden>⬆</span> in Safari, then <b>Add to Home Screen</b>.
        </p>
      )}
    </div>
  );
}
