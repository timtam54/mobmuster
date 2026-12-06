import type { Session } from "../session";
import { Autopilot, nearestBolter } from "./autopilot";
import { DEMO_STEPS, type DemoContext, type DemoStep } from "./demoScript";

export interface DemoView {
  index: number;
  total: number;
  title: string;
  caption: string;
  timeLapse: boolean;
  finished: boolean;
  voice: boolean;
  /** Showing the view from above (the last step). */
  aerial: boolean;
}

/**
 * Plays the guided demo on a session: drives the horse with the autopilot,
 * moves through the steps and plays each step's voice-over if it exists.
 * A step never moves on while its voice-over is still playing.
 */
export class DemoRunner {
  private index = 0;
  private t = 0;
  private readonly autopilot = new Autopilot();
  private readonly ctx: DemoContext = { turnedAtStart: 0, staged: -1 };
  private audio: HTMLAudioElement | null = null;
  private audioPlaying = false;
  private voiceToken = 0;
  finished = false;
  muted = false;

  constructor(
    private readonly session: Session,
    private readonly steps: DemoStep[] = DEMO_STEPS,
  ) {
    this.enter();
  }

  /** Called every frame before the sim steps (real seconds). */
  tick(dt: number) {
    if (this.finished) return;
    const s = this.session;
    const step = this.steps[this.index];
    this.t += dt;
    s.timeScale = step.timeScale ?? 1;
    const ready = this.t >= step.minTime && (!step.done || step.done(s, this.ctx));
    if (!this.audioPlaying && (ready || this.t >= step.maxTime)) this.next();
  }

  /** Called before every sim step: the autopilot rides the current step. */
  steer(simDt = 1 / 60) {
    if (this.finished) return;
    const s = this.session;
    const step = this.steps[this.index];
    // Walking off, a lead that takes off gets rolled back; while ringing, a blow-out is left to settle.
    const reacting = step.onBolt === "roll" && nearestBolter(s) >= 0;
    this.autopilot.drive(s, reacting ? { kind: "headOff", speed: 10 } : step.behaviour, s.controls, simDt);
  }

  next() {
    if (this.index >= this.steps.length - 1) {
      this.finish();
      return;
    }
    this.index++;
    this.enter();
  }

  finish() {
    this.finished = true;
    this.stopAudio();
    this.voiceToken++;
    this.session.timeScale = 1;
    const c = this.session.controls;
    c.throttle = 0;
    c.brake = 0;
    c.steer = 0;
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.audio) this.audio.muted = m;
  }

  view(): DemoView {
    const step = this.steps[this.index];
    return {
      index: this.index,
      total: this.steps.length,
      title: step.title,
      caption: step.caption,
      timeLapse: (step.timeScale ?? 1) > 1,
      finished: this.finished,
      voice: this.audioPlaying,
      aerial: step.aerial ?? false,
    };
  }

  dispose() {
    this.stopAudio();
    if (this.audio) this.audio.src = "";
  }

  private enter() {
    const step = this.steps[this.index];
    this.t = 0;
    this.ctx.turnedAtStart = this.session.herd.brk.stats.turned;
    this.autopilot.reset();
    step.onEnter?.(this.session, this.ctx);
    this.playVoice(step.id);
  }

  private stopAudio() {
    if (this.audio) this.audio.pause();
    this.audioPlaying = false;
  }

  /**
   * One audio element for the whole demo, created and first played from the
   * "Watch the demo" click. Safari, iOS and the Quest browser only allow sound
   * started by a tap, but keep allowing an element once it has played, so
   * every later clip reuses this one rather than making a new player.
   */
  private playVoice(id: string) {
    this.stopAudio();
    if (!this.audio) {
      this.audio = new Audio();
      this.audio.preload = "auto";
      this.audio.addEventListener("ended", () => (this.audioPlaying = false));
      // No file (or the dev server's HTML fallback): play silently with the caption.
      this.audio.addEventListener("error", () => (this.audioPlaying = false));
    }
    const el = this.audio;
    el.muted = this.muted;
    el.src = `/audio/demo/${id}.m4a`;
    this.audioPlaying = true;
    const token = ++this.voiceToken;
    void el.play().catch(() => {
      if (token === this.voiceToken) this.audioPlaying = false;
    });
    // Never hold a step forever if audio stalls.
    setTimeout(() => {
      if (token === this.voiceToken) this.audioPlaying = false;
    }, 45000);
  }
}
