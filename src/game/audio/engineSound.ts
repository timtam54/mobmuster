/**
 * The trail bike's engine: the real sound of a Honda CRM250 trail bike, from
 * the on-board recording "motorbike CRM 250 cc onboard ride pullaway" by
 * martian on Freesound (CC0; see static/audio/bike/README.md).
 *
 * Two long stretches of that recording, each looping seamlessly: the engine
 * idling, and riding along (with its own revs and gear changes). Standing off
 * the throttle you hear the idle; as you get going it fades into the riding
 * sound, nudged up and down in pitch a little with speed and throttle. Short
 * loops pitched a long way sound fake, so the recording is changed as little
 * as possible.
 */

const BED_VERSION = "bed1";

/** The two stretches, for the /sound page. */
export const ENGINE_BEDS = [
  { file: "idle", label: "Idling" },
  { file: "ride", label: "Riding along" },
] as const;

export function bedUrl(file: string): string {
  return `/audio/bike/${file}.wav?v=${BED_VERSION}`;
}

/** Road speed at which the riding sound is at its normal pitch, m/s (~30 km/h). */
const CRUISE = 8.5;

export class EngineSound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private idle: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private ride: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private load = 0;
  private on = false;

  /** Create the audio graph and load the sound. Call from a click (browsers only start audio from one). */
  unlock() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);
    void this.loadBeds(ctx);
  }

  private async loadBeds(ctx: AudioContext) {
    try {
      const [idleBuf, rideBuf] = await Promise.all(
        ["idle", "ride"].map((f) =>
          fetch(bedUrl(f))
            .then((r) => r.arrayBuffer())
            .then((b) => ctx.decodeAudioData(b)),
        ),
      );
      const make = (buffer: AudioBuffer) => {
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.loop = true;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        src.connect(gain).connect(this.master!);
        src.start();
        return { src, gain };
      };
      this.idle = make(idleBuf);
      this.ride = make(rideBuf);
    } catch (e) {
      console.warn("Engine sound failed to load; the bike will be silent.", e);
    }
  }

  /** Engine running (riding the bike) or silent (paused, another rider, the demo). */
  setRunning(on: boolean) {
    if (on === this.on || !this.ctx || !this.master) return;
    this.on = on;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(on ? 0.9 : 0, t, on ? 0.2 : 0.08);
  }

  /** Update from the bike every frame: throttle 0..1, road speed m/s, frame time s. */
  update(throttle: number, speed: number, dt: number) {
    if (!this.ctx || !this.idle || !this.ride || !this.on) return;
    const v = Math.abs(speed);
    // How hard it's working: on the throttle, or moving along.
    const target = Math.min(1, Math.max(throttle, v / CRUISE));
    // Picks up quickly, settles back to idle more slowly.
    this.load += (target - this.load) * (1 - Math.exp(-(target > this.load ? 4 : 1.5) * dt));
    const l = this.load;
    const t = this.ctx.currentTime;
    // Equal-power fade from idle into riding.
    this.idle.gain.gain.setTargetAtTime(Math.cos((l * Math.PI) / 2), t, 0.05);
    this.ride.gain.gain.setTargetAtTime(Math.sin((l * Math.PI) / 2), t, 0.05);
    // Small pitch changes only: idle revs up a touch on the throttle; riding follows speed.
    this.idle.src.playbackRate.setTargetAtTime(1 + throttle * 0.15, t, 0.08);
    this.ride.src.playbackRate.setTargetAtTime(0.82 + Math.min(1.3, v / CRUISE) * 0.18 + throttle * 0.06, t, 0.1);
  }
}

/** One engine for the whole app: unlocked from the Ride click, driven by the scene. */
export const engineSound = new EngineSound();
