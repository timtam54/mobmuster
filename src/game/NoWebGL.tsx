/** Shown instead of a black screen when the browser can't draw 3D. */
export function NoWebGL() {
  return (
    <div className="flex h-screen w-full items-center justify-center bg-[#1f1e1a] p-6 font-sans text-stone-100">
      <div className="max-w-md rounded-2xl bg-black/30 p-6 text-sm leading-6">
        <h1 className="text-xl font-semibold">3D graphics are switched off in this browser</h1>
        <p className="mt-3 text-stone-300">
          The muster needs your browser's 3D graphics (WebGL), and they aren't available right now. Usually that's
          because the browser's graphics crashed and it turned them off, or hardware acceleration is turned off.
        </p>
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-stone-300">
          <li>Quit the browser completely and open it again.</li>
          <li>
            In Chrome: Settings → System → turn on <b>Use graphics acceleration when available</b>, then relaunch.
          </li>
          <li>Or try another browser (Safari, Edge, Firefox).</li>
        </ol>
        <p className="mt-4 text-stone-400">
          <a href="/videos" className="font-semibold text-amber-300 hover:underline">
            Modelling Cattle from Videos
          </a>
          , Herd settings (
          <a href="/debug" className="font-semibold text-amber-300 hover:underline">
            /debug
          </a>
          ) and the{" "}
          <a href="/guide.html" className="font-semibold text-amber-300 hover:underline">
            Help &amp; guide
          </a>{" "}
          still work without 3D.
        </p>
      </div>
    </div>
  );
}
