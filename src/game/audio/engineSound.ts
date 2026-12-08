/**
 * The trail bike's engine, from a real recording: three short loops (idle,
 * mid revs, high revs) cut from an on-board recording of a Honda CRM250
 * two-stroke trail bike being ridden, "motorbike CRM 250 cc onboard ride
 * pullaway" by martian on Freesound (CC0; see static/audio/bike/README.md).
 *
 * All three play at once, each sped up or slowed down to the current revs,
 * and they're blended by how close the revs are to each one, the way driving
 * games do it. Throttle opens the tone up and adds volume; easing off sounds
 * softer and duller, like the overrun.
 *
 * Revs come from throttle and road speed through a five-speed box: rev it
 * standing still, and it changes up as you speed up.
 */

const IDLE_RPM = 1600;
/** Kept within about 1.7x of the highest loop: pitched further, recordings start to sound fake. */
const MAX_RPM = 9000;
/** Road speed (m/s) at MAX_RPM in each gear. */
const GEAR_TOP = [4.2, 6.6, 8.6, 10.2, 11.8];
/** Change up above this share of a gear's range, down below the lower one. */
const SHIFT_UP = 0.88;
const SHIFT_DOWN = 0.45;

/** Each loop and the revs it was recorded at (measured from its firing rate; see assets-src/engine/cut_loops.py). */
const LOOPS = [
  { url: "/audio/bike/idle.wav", rpm: 1651 },
  { url: "/audio/bike/mid.wav", rpm: 3013 },
  { url: "/audio/bike/high.wav", rpm: 5760 },
];

interface Voice {
  src: AudioBufferSourceNode;
  gain: GainNode;
  rpm: number;
}

export class EngineSound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private tone: BiquadFilterNode | null = null;
  private voices: Voice[] = [];
  private rpm = IDLE_RPM;
  private gear = 0;
  private on = false;

  /** Create the audio graph and load the loops. Call from a click (browsers only start audio from one). */
  unlock() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    this.tone = ctx.createBiquadFilter();
    this.tone.type = "lowpass";
    this.tone.Q.value = 0.7;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.tone.connect(this.master).connect(ctx.destination);
    void this.load(ctx);
  }

  private async load(ctx: AudioContext) {
    try {
      const buffers = await Promise.all(
        LOOPS.map((l) => fetch(l.url).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b))),
      );
      this.voices = buffers.map((buffer, i) => {
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.loop = true;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        src.connect(gain).connect(this.tone!);
        // Start each loop at a different point so they don't line up.
        src.start(0, (buffer.duration * i) / LOOPS.length);
        return { src, gain, rpm: LOOPS[i].rpm };
      });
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
    this.master.gain.setTargetAtTime(on ? 0.6 : 0, t, on ? 0.15 : 0.08);
  }

  /** Update from the bike every frame: throttle 0..1, road speed m/s, frame time s. */
  update(throttle: number, speed: number, dt: number) {
    if (!this.ctx || !this.tone || !this.master || !this.on || this.voices.length === 0) return;
    const v = Math.abs(speed);
    let target: number;
    if (v < 0.4) {
      // Standing: clutch in, revving freely.
      this.gear = 0;
      target = IDLE_RPM + throttle * (MAX_RPM * 0.7 - IDLE_RPM);
    } else {
      const frac = () => v / GEAR_TOP[this.gear];
      while (this.gear < GEAR_TOP.length - 1 && frac() > SHIFT_UP) this.gear++;
      while (this.gear > 0 && v / GEAR_TOP[this.gear - 1] < SHIFT_DOWN * 1.6 && frac() < SHIFT_DOWN) this.gear--;
      // On the throttle the revs sit a little above road speed; off it they fall back.
      target = Math.max(IDLE_RPM, frac() * MAX_RPM) + throttle * 500;
    }
    // Revs climb fast and fall slower, like a flywheel.
    const rate = target > this.rpm ? 8 : 3.5;
    this.rpm += (target - this.rpm) * (1 - Math.exp(-rate * dt));
    const r = Math.min(MAX_RPM, this.rpm);

    // Blend the loops by how close the revs are to each (in octaves), equal-power.
    const t = this.ctx.currentTime;
    const weights = this.voices.map((vo) => {
      const octaves = Math.log2(r / vo.rpm);
      return Math.max(0, 1 - Math.abs(octaves) / 1.1);
    });
    // Past the ends, the nearest loop carries on alone.
    if (r <= this.voices[0].rpm) weights[0] = 1;
    if (r >= this.voices[this.voices.length - 1].rpm) weights[weights.length - 1] = 1;
    const sum = Math.hypot(...weights) || 1;
    this.voices.forEach((vo, i) => {
      vo.src.playbackRate.setTargetAtTime(Math.min(1.8, Math.max(0.6, r / vo.rpm)), t, 0.03);
      vo.gain.gain.setTargetAtTime(weights[i] / sum, t, 0.04);
    });

    // On the throttle: brighter and louder. Off it: duller, like the overrun.
    this.tone.frequency.setTargetAtTime(1400 + throttle * 5000 + (r / MAX_RPM) * 2000, t, 0.05);
    this.master.gain.setTargetAtTime(0.45 + throttle * 0.35 + (r / MAX_RPM) * 0.2, t, 0.06);
  }
}

/** One engine for the whole app: unlocked from the Ride click, driven by the scene. */
export const engineSound = new EngineSound();
