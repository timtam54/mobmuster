/* eslint-disable react-hooks/refs, react-hooks/set-state-in-effect, react-hooks/exhaustive-deps --
   Copied as-is from JobSafePro, where it's in use on every walkthrough; this project's newer React
   lint rules flag its timers and refs, which work as intended here. */
// Copied from JobSafePro's walkthrough player (components/demo/WalkthroughPlayer.tsx; see its
// docs/Demo-Walkthroughs.md), with the mustering game's title and end slides and no audit logging.
//
// A slideshow of hand-built app screens (sample data, no sign-in) that plays
// like a screen recording: each step shows a screen, eases in on the part that
// matters, shows what's clicked / tapped next (ripple + highlight ring), then
// moves on. Screens are drawn on a fixed canvas and scaled to fit, so every
// position is in canvas pixels:
//   device "browser" - 1200 x 760 canvas in a browser window, mouse cursor
//   device "phone"   - 390 x 844 canvas in a phone frame, finger taps
// A step can scroll a tall screen (scroll = px from the top); its focus / click /
// ring positions are in the screen's own (unscrolled) pixels.

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { AnimatePresence, motion, useReducedMotion } from "framer-motion"
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, Volume2, VolumeX, X } from "lucide-react"
import { createDemoMusic } from "./demoMusic"

export const CANVAS_W = 1200
export const CANVAS_H = 760
export const PHONE_W = 390
export const PHONE_H = 844

export interface WalkStep {
  /** Key into `screens` - steps that share a screen don't fade between them. */
  screen: string
  caption: string
  detail?: string
  /** Point to ease in on and how far. Omit for the whole screen. */
  focus?: { x: number; y: number; scale: number }
  /** Where the cursor clicks / the finger taps. */
  click?: { x: number; y: number }
  /** Box to ring. */
  ring?: { x: number; y: number; w: number; h: number }
  /** Scroll a tall screen down by this many px. */
  scroll?: number
  /** How long the step shows, ms (default 6500). */
  duration?: number
  /** Browser address bar for this step, when the walkthrough moves between pages (default: the player's `url`). */
  url?: string
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** A link can start part way through: ?step=N (N as shown in the caption; 1 = the title slide). */
function takeDemoStartStep(): number {
  const n = Number(new URLSearchParams(window.location.search).get("step"))
  return Number.isFinite(n) && n > 1 ? n - 1 : 0
}

// The device's sides, top and bottom as 3D faces going back from the screen
// (needs transform-style: preserve-3d on the device). Flat-on they're edge-on and
// invisible; tilted, the side facing the viewer shows. Kept clear of the rounded
// corners so they don't stick out past them.
function DeviceEdges({ depth, border, radius }: { depth: number; border: number; radius: number }) {
  const side = "linear-gradient(to right, #9ca3af, #4b5563 35%, #1f2937)"
  const face: React.CSSProperties = { position: "absolute", pointerEvents: "none" }
  return (
    <>
      <span style={{ ...face, left: -border, top: radius, bottom: radius, width: depth, transformOrigin: "left center", transform: "rotateY(90deg)", background: side }} />
      <span style={{ ...face, right: -border, top: radius, bottom: radius, width: depth, transformOrigin: "right center", transform: "rotateY(-90deg)", background: side }} />
      <span style={{ ...face, top: -border, left: radius, right: radius, height: depth, transformOrigin: "center top", transform: "rotateX(-90deg)", background: "linear-gradient(to bottom, #9ca3af, #1f2937)" }} />
      <span style={{ ...face, bottom: -border, left: radius, right: radius, height: depth, transformOrigin: "center bottom", transform: "rotateX(90deg)", background: "linear-gradient(to top, #9ca3af, #1f2937)" }} />
    </>
  )
}

// How long a step stays up. Its zoom / pointer / click play out as they always have; the
// hold after them (until `duration`) is halved - it read as a pause at the end of each
// step (2026-11-25). A step with a description keeps at least 3.5 s to read it.
function stepMs(step: WalkStep): number {
  const full = step.duration ?? 6500
  const busy = step.click ? 4100 : step.focus || step.ring ? 2300 : 1500   // click lands 3.3 s + ripple; zoom ends ~2.2 s
  const ms = full <= busy ? full : busy + (full - busy) / 2
  return step.detail ? Math.max(ms, 3500) : ms
}

export default function WalkthroughPlayer({ steps: bodySteps, screens: bodyScreens, fixed = {}, title, device = "browser", url = "mango-mushroom-0c7c12010.5.azurestaticapps.net", autoStart = false, intro, outro = true, popup = false, onExit, music: musicSrc }: {
  steps: WalkStep[]
  screens: Record<string, ReactNode>
  /** Per screen: parts that stay put while the screen scrolls (e.g. a pop-up's header bar). */
  fixed?: Record<string, ReactNode>
  /** Start playing full screen straight away (e.g. opened from /demo#risk). */
  autoStart?: boolean
  /** Shown only full screen, over the page (e.g. as a page's Tour) - nothing inline. Use with autoStart. */
  popup?: boolean
  /** Called when full screen is closed (X or Esc). */
  onExit?: () => void
  /** Title slide before the first step. */
  intro?: { title: string; subtitle?: string }
  /** End slide after the last step (default on). */
  outro?: boolean
  title?: string
  device?: "browser" | "phone"
  url?: string
  /** Background track for this walkthrough (default: the shared demo music). */
  music?: string
}) {
  const phone = device === "phone"
  const W = phone ? PHONE_W : CANVAS_W
  const H = phone ? PHONE_H : CANVAS_H
  // Title slide first and logo slide last, drawn by the player itself.
  // (Memoised: a new step object each render would restart the step's timeline.)
  const introTitle = intro?.title, introSub = intro?.subtitle
  const steps: WalkStep[] = useMemo(() => [
    ...(introTitle ? [{ screen: "__intro", caption: introTitle, detail: introSub, duration: 4500 }] : []),
    ...bodySteps,
    ...(outro ? [{ screen: "__outro", caption: "Mustering Demo", detail: "Clancy's cattle mustering trainer, on a computer, a phone or a VR headset", duration: 5000 }] : []),
  ], [bodySteps, introTitle, introSub, outro])
  const screens: Record<string, ReactNode> = {
    ...bodyScreens,
    __intro: (
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 overflow-hidden bg-gradient-to-b from-[#c98d4f] via-[#7a4a1e] to-[#2a1c10] px-10 text-center text-white" style={{ height: H }}>
        {/* Clancy's logo: the rider in the dust, in a circle. */}
        <motion.img src="/images/clancy-logo.png" alt="Clancy's logo" className={`relative rounded-full shadow-2xl ${phone ? "h-36 w-36" : "h-52 w-52"}`} initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.8 }} />
        <motion.p className={`relative font-extrabold leading-tight drop-shadow-lg ${phone ? "text-3xl" : "text-5xl"}`} initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.3, duration: 0.7 }}>{intro?.title}</motion.p>
        {intro?.subtitle && <motion.p className={`relative max-w-2xl text-amber-100 drop-shadow ${phone ? "text-base" : "text-2xl"}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.8, duration: 0.7 }}>{intro.subtitle}</motion.p>}
      </div>
    ),
    __outro: (
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 overflow-hidden bg-gradient-to-b from-[#2a1c10] via-[#7a4a1e] to-[#c98d4f] text-center text-white" style={{ height: H }}>
        <motion.img src="/images/clancy-logo.png" alt="Clancy's logo" className={`relative rounded-full shadow-2xl ${phone ? "h-40 w-40" : "h-60 w-60"}`} initial={{ scale: 0.6, opacity: 0, rotate: -8 }} animate={{ scale: 1, opacity: 1, rotate: 0 }} transition={{ duration: 0.9, type: "spring" }} />
        <motion.p className={`relative font-extrabold drop-shadow-lg ${phone ? "text-4xl" : "text-6xl"}`} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }}>
          <span className="text-white">Mustering</span> <span className="text-amber-400">Demo</span>
        </motion.p>
        <motion.p className={`relative text-amber-100 drop-shadow ${phone ? "text-sm" : "text-xl"}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.9 }}>Clancy's method, in the saddle</motion.p>
      </div>
    ),
  }
  const reduce = useReducedMotion()
  // Safari (and every browser on an iPhone / iPad - they all use Safari's engine) can't
  // draw the zoomed screen inside the 3D-tilted device: it renders it as one texture,
  // goes over its size limit and blanks the screen (white or black flashes). There the
  // device stays flat - no tilt or edge faces; the zoom and everything else still play.
  const [flat, setFlat] = useState(false)
  useEffect(() => {
    const ua = navigator.userAgent
    const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
    setFlat(ios || (/Safari/.test(ua) && !/Chrome|Chromium|Edg|OPR|Android/.test(ua)))
  }, [])
  const [i, setI] = useState(0)
  const [playing, setPlaying] = useState(false)
  const playingRef = useRef(playing); playingRef.current = playing
  // Nothing moves until Play; Play opens it full screen over the page (no site header / footer).
  const [started, setStarted] = useState(false)
  const [full, setFull] = useState(false)
  // Background music while it plays full screen (mute remembered on this device).
  const [muted, setMuted] = useState(false)
  const mutedRef = useRef(muted); mutedRef.current = muted
  const music = useRef<ReturnType<typeof createDemoMusic> | null>(null)
  const [phase, setPhase] = useState<0 | 1 | 2 | 3>(0) // 0 enter, 1 zoomed, 2 pointer there, 3 clicked
  const [k, setK] = useState(1)
  const boxRef = useRef<HTMLDivElement>(null)
  const step = steps[i]

  // Scale the canvas to the width available. Re-measured when full screen opens or
  // closes: as a page's Tour button (popup) the canvas only exists once it's full
  // screen, so measuring on first render left it at full size and cut off the right side.
  useLayoutEffect(() => {
    const el = boxRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setK(el.clientWidth / W))
    ro.observe(el)
    setK(el.clientWidth / W)
    return () => ro.disconnect()
  }, [W, full])

  // Timeline for the current step.
  useEffect(() => {
    setPhase(0)
    if (!started) return
    const t: ReturnType<typeof setTimeout>[] = []
    t.push(setTimeout(() => setPhase(1), 900))
    if (step.click) {
      t.push(setTimeout(() => setPhase(2), 2200))
      t.push(setTimeout(() => setPhase(3), 3300))
    }
    if (playing) t.push(setTimeout(() => setI((n) => (n + 1 < steps.length ? n + 1 : n)), stepMs(step)))
    return () => t.forEach(clearTimeout)
  }, [i, playing, started, step, steps.length])

  // Full screen: Esc closes it, and the page behind doesn't scroll.
  useEffect(() => {
    if (!full) return
    // Esc closes; arrow keys step back / forward (handy when presenting)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFull(false)
      else if (e.key === "ArrowRight") setI((n) => Math.min(n + 1, steps.length - 1))
      else if (e.key === "ArrowLeft") setI((n) => Math.max(n - 1, 0))
    }
    const prev = document.body.style.overflow
    document.body.style.overflow = "hidden"
    window.addEventListener("keydown", onKey)
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prev }
  }, [full, steps.length])
  useEffect(() => { try { setMuted(localStorage.getItem("demoMuted") === "1") } catch { /* storage blocked */ } }, [])
  useEffect(() => {
    if (!music.current) music.current = createDemoMusic(musicSrc)
    if (full && playing && !muted) music.current.start(); else music.current.pause()
  }, [full, playing, muted])
  useEffect(() => () => music.current?.stop(), [])
  const toggleMute = () => setMuted((m) => { try { localStorage.setItem("demoMuted", m ? "0" : "1") } catch { /* storage blocked */ } return !m })

  // Audit (the audit table, like page visits): which walkthrough was watched and how far -
  // play:<title> when it starts, finished:<title> at the last slide, or
  // stopped:<title>@<slide>/<slides> if it's closed part way. Page "demo" on /demo, or
  // "tour/<page>" when played from a page's Tour button.
  // (No audit log in the mustering game.)
  const logAudit = (what: string) => void what
  const auditName = title || "walkthrough"
  const watching = useRef(false)
  const furthest = useRef(0)
  const finishedLogged = useRef(false)

  const play = (from?: number) => {
    if (!watching.current) {
      watching.current = true
      finishedLogged.current = false
      furthest.current = from ?? i
      logAudit(`play:${auditName}`)
    }
    if (from !== undefined) setI(from)
    setStarted(true); setFull(true); setPlaying(true)
    // Start the music inside the click itself - phones only allow sound from a tap.
    if (!muted) { if (!music.current) music.current = createDemoMusic(musicSrc); music.current.start() }
  }

  // Opened from a link to this demo: play it full screen from the start - or from the
  // step the link names (/demo#induction#3).
  useEffect(() => { if (autoStart) play(Math.min(takeDemoStartStep(), steps.length - 1)) // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart])
  // Started without a tap, the browser keeps it silent - the first tap or key anywhere starts the music.
  useEffect(() => {
    if (!autoStart) return
    const unblock = () => { if (!mutedRef.current && playingRef.current) music.current?.start() }
    window.addEventListener("pointerdown", unblock, { once: true })
    window.addEventListener("keydown", unblock, { once: true })
    return () => { window.removeEventListener("pointerdown", unblock); window.removeEventListener("keydown", unblock) }
  }, [autoStart])

  // How far they got - and the end, logged once.
  useEffect(() => {
    if (!watching.current) return
    furthest.current = Math.max(furthest.current, i)
    if (i === steps.length - 1 && !finishedLogged.current) { finishedLogged.current = true; logAudit(`finished:${auditName}`) }
  }, [i, steps.length, logAudit, auditName])
  // Closed part way (the X, Esc, or leaving the page).
  const logStopped = () => {
    if (!watching.current) return
    watching.current = false
    if (!finishedLogged.current) logAudit(`stopped:${auditName}@${furthest.current + 1}/${steps.length}`)
  }
  useEffect(() => {
    window.addEventListener("pagehide", logStopped)
    return () => window.removeEventListener("pagehide", logStopped)
  })

  // Stop at the end.
  useEffect(() => { if (i === steps.length - 1) { const t = setTimeout(() => setPlaying(false), stepMs(step)); return () => clearTimeout(t) } }, [i, steps.length, step])

  const scroll = step.scroll ?? 0
  // Zoom: move the focus point (on screen, after scrolling) to the middle, without showing past the edges.
  const zoomed = phase >= 1 && !!step.focus && !reduce
  const s = zoomed ? step.focus!.scale : 1
  const fx = zoomed ? clamp(step.focus!.x, W / 2 / s, W - W / 2 / s) : W / 2
  const fy = zoomed ? clamp(step.focus!.y - scroll, H / 2 / s, H - H / 2 / s) : H / 2
  const tx = W / 2 - s * fx
  const ty = H / 2 - s * fy

  // Browser: the cursor rests bottom-right until a step clicks something.
  const cursor = step.click && phase >= 2 ? step.click : { x: W - 120, y: H - 80 + scroll }

  const go = (n: number) => { setI(clamp(n, 0, steps.length - 1)) }

  const canvas = (
    <div ref={boxRef} className={`relative w-full overflow-hidden bg-gray-100 ${phone ? "rounded-[2.2rem]" : "rounded-lg"}`} style={{ height: H * k }}>
      {/* The screens are pictures - never clickable. In the tilted 3D device a screen (e.g. the
          title slide) can sit in front of the Play button, so clicks pass through to it. */}
      <div className="pointer-events-none absolute left-0 top-0 origin-top-left" style={{ width: W, height: H, transform: `scale(${k})` }}>
        {/* The zoom never shows past the canvas (see fx / fy), so it's clipped to it: Safari
            otherwise builds a layer for the whole tall screen (2-3000px) at the zoomed size,
            can't paint it in time and shows white tiles. */}
        <motion.div className="absolute inset-0 origin-top-left overflow-hidden" animate={{ x: tx, y: ty, scale: s }} transition={{ duration: 1.3, ease: [0.4, 0, 0.2, 1] }}>
          {/* Scrolled content: the screen plus everything positioned on it. Moved with
              top (not a transform) so it stays inside the clipped zoom layer. */}
          <motion.div className="absolute left-0 w-full" style={{ minHeight: H }} initial={false} animate={{ top: -scroll }} transition={{ duration: 1.2, ease: "easeInOut" }}>
            <AnimatePresence initial={false}>
              <motion.div key={step.screen} className="absolute left-0 top-0 w-full" style={{ minHeight: H }}
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.7 }}>
                {screens[step.screen]}
              </motion.div>
            </AnimatePresence>

            {/* Highlight ring */}
            <AnimatePresence>
              {step.ring && phase >= 1 && (
                // Amber ring = look here / about to tap; turns blue when clicked. The dimming
                // around it is a big shadow, kept inside a box around the visible part of the
                // screen - an animated 20,000px shadow is too big a layer for Safari.
                <motion.div key={`ring-${i}`} className="pointer-events-none absolute left-0 overflow-hidden"
                  style={{ top: scroll - H, width: W, height: H * 3 }}
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.35 }}>
                  <div className={`absolute rounded-xl border-4 transition-colors duration-300 ${step.click && phase === 3 ? "border-blue-500 bg-blue-500/20" : "border-amber-400"}`}
                    style={{ left: step.ring.x - 6, top: step.ring.y - 6 - (scroll - H), width: step.ring.w + 12, height: step.ring.h + 12, boxShadow: "0 0 0 9999px rgba(15,23,42,0.18)" }} />
                </motion.div>
              )}
            </AnimatePresence>

            {/* Click / tap ripple */}
            <AnimatePresence>
              {step.click && phase === 3 && (
                <motion.span key={`ripple-${i}`} className="pointer-events-none absolute rounded-full border-4 border-blue-500"
                  style={{ left: step.click.x - 30, top: step.click.y - 30, width: 60, height: 60 }}
                  initial={{ opacity: 0.9, scale: 0.2 }} animate={{ opacity: 0, scale: 1.4 }} transition={{ duration: 0.8 }} />
              )}
            </AnimatePresence>

            {phone ? (
              // Finger: a soft dot that lands on the tap point and presses.
              <AnimatePresence>
                {step.click && phase >= 2 && (
                  <motion.span key={`finger-${i}`} className="pointer-events-none absolute z-50 rounded-full border-2 border-white bg-gray-900/35 shadow-lg"
                    style={{ left: step.click.x - 22 / s, top: step.click.y - 22 / s, width: 44 / s, height: 44 / s }}
                    initial={{ opacity: 0, scale: 1.6 }} animate={{ opacity: 1, scale: phase === 3 ? 0.8 : 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.45 }} />
                )}
              </AnimatePresence>
            ) : (
              // Cursor (kept the same size while zoomed).
              <motion.div className="pointer-events-none absolute z-50"
                animate={{ left: cursor.x, top: cursor.y, scale: (phase === 3 ? 0.85 : 1) / s }}
                transition={{ duration: 1, ease: "easeInOut" }} style={{ transformOrigin: "0 0" }}>
                <svg width="28" height="28" viewBox="0 0 24 24" className="drop-shadow-lg">
                  <path d="M4 2l16 9.5-7 1.5-3.5 7z" fill="#111827" stroke="white" strokeWidth="1.5" strokeLinejoin="round" />
                </svg>
              </motion.div>
            )}
          </motion.div>
        </motion.div>
        {/* Parts of the screen that don't scroll or zoom (e.g. a pop-up's header bar) */}
        {fixed[step.screen] && <div className="pointer-events-none absolute inset-0">{fixed[step.screen]}</div>}
      </div>
      {/* Before it starts: one big Play button */}
      {!started && (
        <button type="button" onClick={() => play(0)} aria-label="Play the demo"
          className="absolute inset-0 z-[60] flex flex-col items-center justify-center gap-3 bg-black/35 text-white transition hover:bg-black/25">
          <span className="flex h-20 w-20 items-center justify-center rounded-full bg-[#1f7d70] shadow-2xl ring-4 ring-white/70"><Play className="ml-1 h-9 w-9" /></span>
          <span className="rounded-full bg-black/50 px-4 py-1.5 text-sm font-semibold">Play the demo</span>
        </button>
      )}
    </div>
  )

  // Full screen: as big as fits the window height. The phone takes the whole height -
  // no title or step dots; its caption sits beside it and the controls float in a corner.
  const tall = full && phone
  // dvh = the height you can actually see: on an iPhone 100vh includes the area behind
  // Safari's address bar and toolbar, which pushed the controls off the bottom.
  const fullWidth = phone ? "min(100%, calc((100dvh - 58px) * 390 / 844 + 26px))" : "min(100%, calc((100dvh - 250px) * 1200 / 760 + 16px))"

  const controls = (
    <div className={`flex items-center gap-3 ${tall ? "rounded-full bg-white/90 p-1.5 shadow-lg ring-1 ring-gray-200" : ""}`}>
      <button type="button" onClick={() => go(i - 1)} disabled={i === 0} aria-label="Previous" className="rounded-full border border-gray-300 bg-white p-2 text-gray-700 hover:bg-gray-50 disabled:opacity-40"><ChevronLeft className="h-5 w-5" /></button>
      {i === steps.length - 1 && !playing ? (
        <button type="button" onClick={() => play(0)} aria-label="Replay" className="rounded-full bg-[#1f7d70] p-3 text-white shadow hover:bg-[#186457]"><RotateCcw className="h-5 w-5" /></button>
      ) : (
        <button type="button" onClick={() => (full ? setPlaying(!playing) : play())} aria-label={playing ? "Pause" : "Play"} className="rounded-full bg-[#1f7d70] p-3 text-white shadow hover:bg-[#186457]">{playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}</button>
      )}
      <button type="button" onClick={() => go(i + 1)} disabled={i === steps.length - 1} aria-label="Next" className="rounded-full border border-gray-300 bg-white p-2 text-gray-700 hover:bg-gray-50 disabled:opacity-40"><ChevronRight className="h-5 w-5" /></button>
      <button type="button" onClick={toggleMute} aria-label={muted ? "Turn music on" : "Mute music"} title={muted ? "Turn music on" : "Mute music"} className="rounded-full border border-gray-300 bg-white p-2 text-gray-700 hover:bg-gray-50">{muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}</button>
    </div>
  )

  // Tell the page when full screen closes (popup mode: that's the whole player gone).
  const wasFull = useRef(false)
  useEffect(() => {
    if (full) wasFull.current = true
    else if (wasFull.current) { wasFull.current = false; logStopped(); onExit?.() }
  }, [full, onExit])
  if (popup && !full) return null

  return (
    // data-walk-step / -steps: the step on screen (as numbered in the captions) and how many
    // there are - read by the walkthrough highlight check; nothing visible.
    <div data-walk-step={i + 1} data-walk-steps={steps.length} className={full ? `fixed inset-0 z-[1000] flex flex-col items-center justify-center overflow-y-auto bg-gradient-to-r from-gray-300 via-white to-gray-300 px-4 ${tall ? "py-4" : "py-6"}` : "w-full"}>
      {full && (
        <button type="button" onClick={() => { setFull(false); setPlaying(false) }} aria-label="Close"
          className="absolute right-4 top-4 z-10 rounded-full bg-gray-900 p-2.5 text-white shadow-lg hover:bg-gray-700"><X className="h-5 w-5" /></button>
      )}
      {title && !tall && <p className="mb-3 text-center text-sm font-semibold uppercase tracking-widest text-[#1f7d70]">{title}</p>}

      {/* The device, with a slight 3D tilt when showing the whole screen */}
      <div style={{ ...(flat ? {} : { perspective: 1800 }), ...(full ? { width: fullWidth } : {}) }} className={full ? "mx-auto" : phone ? "mx-auto w-full max-w-[340px]" : ""}>
        <motion.div
          animate={reduce || flat ? {} : zoomed ? { rotateX: 0, rotateY: 0 } : phone ? { rotateX: 5, rotateY: i % 2 ? 12 : -12 } : { rotateX: 6, rotateY: i % 2 ? 7 : -7 }}
          transition={{ duration: 1.2, ease: "easeInOut" }}
          style={flat ? undefined : { transformStyle: "preserve-3d" }}
          className={phone ? "relative rounded-[2.8rem] border-[3px] border-gray-700 bg-gray-950 p-2.5 shadow-2xl" : "relative rounded-2xl border border-gray-300 bg-gray-900 p-2 shadow-2xl"}
        >
          {/* Thickness: edge faces set back from the screen, so a tilt shows the side turned towards you */}
          {!reduce && !flat && <DeviceEdges depth={phone ? 26 : 20} border={phone ? 3 : 1} radius={phone ? 44 : 16} />}
          {phone ? (
            <>
              {canvas}
              {/* Dynamic island */}
              <div className="pointer-events-none absolute left-1/2 top-4 z-10 h-6 w-24 -translate-x-1/2 rounded-full bg-black" />
            </>
          ) : (
            <>
              <div className="flex items-center gap-1.5 px-2 pb-2">
                <span className="h-2.5 w-2.5 rounded-full bg-red-400" />
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                <span className="h-2.5 w-2.5 rounded-full bg-green-400" />
                <span className="ml-3 flex-1 truncate rounded bg-gray-700 px-3 py-0.5 text-[11px] text-gray-300">{step?.url ?? url}</span>
              </div>
              {canvas}
            </>
          )}
        </motion.div>
      </div>

      {tall ? (
        <>
          {/* Caption beside the phone (wide screens), controls floating bottom-right */}
          <AnimatePresence mode="wait">
            <motion.div key={i} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 10 }} transition={{ duration: 0.4 }}
              className="absolute left-10 top-1/2 hidden max-w-sm -translate-y-1/2 lg:block">
              <p className="text-3xl font-bold leading-tight text-gray-900">{step.caption}</p>
              {step.detail && <p className="mt-3 text-lg text-gray-600">{step.detail}</p>}
            </motion.div>
          </AnimatePresence>
          <div className="absolute bottom-4 right-4">{controls}</div>
        </>
      ) : (
        <div className="mt-5 flex flex-col items-center gap-3">
          <AnimatePresence mode="wait">
            <motion.div key={i} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.4 }}
              className="min-h-[4rem] max-w-2xl text-center">
              <p className="text-lg font-bold text-gray-900"><span className="text-[#1f7d70]">{i + 1}.</span> {step.caption}</p>
              {step.detail && <p className="mt-1 text-sm text-gray-600">{step.detail}</p>}
            </motion.div>
          </AnimatePresence>
          {controls}
          <div className="flex flex-wrap justify-center gap-1.5">
            {steps.map((_, n) => (
              <button key={n} type="button" onClick={() => go(n)} aria-label={`Step ${n + 1}`}
                className={`h-2 rounded-full transition-all ${n === i ? "w-6 bg-[#1f7d70]" : "w-2 bg-gray-300 hover:bg-gray-400"}`} />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
