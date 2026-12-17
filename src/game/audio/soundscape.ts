/**
 * The paddock's sound: outback ambience, the cattle (moos, stirred-up bawls,
 * mismothered calves and their mothers answering, the mob's hooves) and the
 * horse under you (footfalls in time with its gait, snorts, saddle creak).
 *
 * All recordings are CC0 from Freesound (static/audio/README.md), cut by
 * assets-src/audio/build_paddock.py. Web Audio, one AudioContext unlocked from
 * a click (like the bike engine). Cattle calls and birds are placed in 3D around
 * the listener (the camera, so in VR you hear them where they are as you turn
 * your head); the mob's hooves are two looping beds whose loudness and
 * direction follow the moving cattle nearby, not one sound per beast.
 */
import type * as THREE from "three";
import type { Session } from "@/src/game/session";
import type { Herd } from "@/src/sim/herd";
import {
  CALF_BAWL_RATE,
  COW_ANSWER_CHANCE,
  herdMix,
  hoofPattern,
  isMismotheredCalf,
  mobCallRate,
} from "./soundscapeLogic";

const VERSION = "pad1";
const LOOP_PAD = 0.25; // seconds of wrap-around each end of a bed (see build_paddock.py)

/** Looping beds and their loop lengths, s. */
const BEDS = { "amb-wind": 30, "amb-birds": 40, "amb-insects": 30, "herd-walk": 12, "herd-run": 6 } as const;
type BedName = keyof typeof BEDS;

const range = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}-${i + 1}`);
const ONE_SHOTS = {
  moo: range("moo", 9),
  bawl: range("bawl", 6),
  cow: range("cow", 4),
  calf: range("calf", 7),
  galah: range("galah", 4),
  raven: range("raven", 3),
  magpie: range("magpie", 2),
  hoof: range("hoof", 12),
  snort: range("snort", 5),
  breath: range("breath", 1),
  creak: range("creak", 6),
} as const;
type Kind = keyof typeof ONE_SHOTS;

function url(name: string) {
  return `/audio/paddock/${name}.m4a?v=${VERSION}`;
}

/** Most cattle and bird calls sounding at once. */
const MAX_VOICES = 6;
/** How far ahead the horse's footfalls are scheduled, s. */
const LOOKAHEAD = 0.12;
/** Levels (before the master volume). */
const LEVEL = { wind: 0.32, birds: 0.22, insects: 0.1, herdWalk: 0.55, herdRun: 0.85, cattle: 1.1, birdCall: 0.5, horse: 0.9 };

interface Voice {
  src: AudioBufferSourceNode;
  panner: PannerNode;
  /** Animal it follows, or -1 (a bird). */
  animal: number;
  height: number;
  done: boolean;
}

interface Bed {
  src: AudioBufferSourceNode;
  gain: GainNode;
  /** For the herd beds: a straight path (heard all round) and a placed one (heard from one side). */
  dry?: GainNode;
  wet?: GainNode;
  panner?: PannerNode;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)];

export class Soundscape {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private ambBus: GainNode | null = null;
  private cattleBus: GainNode | null = null;
  private horseBus: GainNode | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private beds = new Map<BedName, Bed>();
  private voices: Voice[] = [];
  private _volume = 0.8;
  private _muted = false;
  private on = false;

  // Cattle state.
  private herd: Herd | null = null;
  private lastCall: Float32Array = new Float32Array(0);
  private answers: { at: number; cow: number }[] = [];
  private mixTimer = 0;
  private nextBird = 4;
  private time = 0;

  // Horse state.
  private strideStart: number | null = null;
  private beat = 0;
  private nextSnort = rand(6, 14);
  private exertion = 0;
  private windPhase = Math.random() * 100;

  get volume() {
    return this._volume;
  }
  get muted() {
    return this._muted;
  }

  /** Master volume 0..1. */
  setVolume(v: number) {
    this._volume = Math.min(1, Math.max(0, v));
    this.applyMaster();
  }

  setMuted(m: boolean) {
    this._muted = m;
    this.applyMaster();
  }

  /** Create the audio graph and start loading the sounds. Call from a click (browsers only start audio from one). */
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
    const bus = (level: number) => {
      const g = ctx.createGain();
      g.gain.value = level;
      g.connect(this.master!);
      return g;
    };
    this.ambBus = bus(1);
    this.cattleBus = bus(LEVEL.cattle);
    this.horseBus = bus(LEVEL.horse);
    void this.load(ctx);
  }

  private async fetchBuffer(ctx: AudioContext, name: string) {
    try {
      const res = await fetch(url(name));
      if (!res.ok) throw new Error(`${res.status}`);
      const buf = await ctx.decodeAudioData(await res.arrayBuffer());
      this.buffers.set(name, buf);
    } catch (e) {
      console.warn(`Sound ${name} failed to load; carrying on without it.`, e);
    }
  }

  private async load(ctx: AudioContext) {
    // Ambience first (it's what you hear straight away), then everything else.
    await Promise.all((Object.keys(BEDS) as BedName[]).map((n) => this.fetchBuffer(ctx, n)));
    for (const n of Object.keys(BEDS) as BedName[]) this.startBed(ctx, n);
    await Promise.all(Object.values(ONE_SHOTS).flat().map((n) => this.fetchBuffer(ctx, n)));
  }

  private startBed(ctx: AudioContext, name: BedName) {
    const buffer = this.buffers.get(name);
    if (!buffer) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.loopStart = LOOP_PAD;
    src.loopEnd = Math.min(buffer.duration, LOOP_PAD + BEDS[name]);
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(gain);
    const bed: Bed = { src, gain };
    if (name.startsWith("herd-")) {
      // Straight through when the mob is all round you, placed when it's off to one side.
      bed.dry = ctx.createGain();
      bed.wet = ctx.createGain();
      bed.panner = ctx.createPanner();
      bed.panner.panningModel = "equalpower";
      bed.panner.distanceModel = "linear";
      bed.panner.rolloffFactor = 0;
      gain.connect(bed.dry).connect(this.cattleBus!);
      gain.connect(bed.wet).connect(bed.panner).connect(this.cattleBus!);
    } else {
      gain.connect(this.ambBus!);
    }
    // Start somewhere random in the loop so the beds don't line up the same each time.
    src.start(0, LOOP_PAD + Math.random() * BEDS[name]);
    this.beds.set(name, bed);
  }

  private applyMaster() {
    if (!this.ctx || !this.master) return;
    const target = this.on && !this._muted ? this._volume : 0;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(target, t, this.on ? 0.4 : 0.1);
  }

  /** Sounding (riding) or silent (paused, menus, the view from above). */
  setRunning(on: boolean) {
    if (on === this.on) return;
    this.on = on;
    if (!on) {
      this.strideStart = null;
      this.answers = [];
    }
    this.applyMaster();
  }

  /** Every frame, from inside the R3F Canvas: listener = the camera. */
  update(session: Session, running: boolean, camera: THREE.Camera, dt: number) {
    this.setRunning(running);
    const ctx = this.ctx;
    if (!ctx || !this.on || ctx.state !== "running") return;
    dt = Math.min(dt, 0.1);
    this.time += dt;
    this.setListener(ctx, camera);

    if (session.herd !== this.herd) this.newHerd(session.herd);
    const r = session.riderState;
    this.updateAmbience(ctx, session, dt);
    this.updateCattle(ctx, session.herd, camera, dt);
    this.updateBirds(ctx, camera, dt);
    if (session.riderKind === "horse" && session.downFor <= 0) this.updateHorse(ctx, r.speed, dt);
    else this.strideStart = null;
  }

  private setListener(ctx: AudioContext, camera: THREE.Camera) {
    const e = camera.matrixWorld.elements;
    const px = e[12];
    const py = e[13];
    const pz = e[14];
    // Camera looks down its -z; up is its +y.
    const fx = -e[8];
    const fy = -e[9];
    const fz = -e[10];
    const ux = e[4];
    const uy = e[5];
    const uz = e[6];
    const l = ctx.listener;
    if (l.positionX) {
      l.positionX.value = px;
      l.positionY.value = py;
      l.positionZ.value = pz;
      l.forwardX.value = fx;
      l.forwardY.value = fy;
      l.forwardZ.value = fz;
      l.upX.value = ux;
      l.upY.value = uy;
      l.upZ.value = uz;
    } else {
      // Older Safari.
      l.setPosition(px, py, pz);
      l.setOrientation(fx, fy, fz, ux, uy, uz);
    }
  }

  private newHerd(herd: Herd) {
    this.herd = herd;
    this.lastCall = new Float32Array(herd.count).fill(-100);
    this.answers = [];
    for (const v of this.voices) {
      try {
        v.src.stop();
      } catch {
        /* already stopped */
      }
    }
    this.voices = [];
  }

  // --- ambience ---

  private updateAmbience(ctx: AudioContext, session: Session, dt: number) {
    const t = ctx.currentTime;
    const speed = Math.abs(session.riderState.speed);
    // Slow gusts; a little more wind in your ears riding fast.
    this.windPhase += dt;
    const gust = 0.75 + 0.15 * Math.sin(this.windPhase * 0.21) + 0.1 * Math.sin(this.windPhase * 0.53 + 1.3);
    const ride = 1 + 0.5 * Math.min(1, speed / 10);
    // Under the bike's engine the bush is harder to hear.
    const duck = session.riderKind === "bike" ? 1 - 0.35 * Math.min(1, speed / 8) : 1;
    this.beds.get("amb-wind")?.gain.gain.setTargetAtTime(LEVEL.wind * gust * ride, t, 0.5);
    this.beds.get("amb-birds")?.gain.gain.setTargetAtTime(LEVEL.birds * duck, t, 0.5);
    this.beds.get("amb-insects")?.gain.gain.setTargetAtTime(LEVEL.insects * duck, t, 0.5);
  }

  private updateBirds(ctx: AudioContext, camera: THREE.Camera, dt: number) {
    this.nextBird -= dt;
    if (this.nextBird > 0) return;
    this.nextBird = rand(7, 20);
    const r = Math.random();
    const kind: Kind = r < 0.4 ? "galah" : r < 0.75 ? "raven" : "magpie";
    const e = camera.matrixWorld.elements;
    const a = Math.random() * Math.PI * 2;
    const d = rand(35, 110);
    this.playVoice(ctx, kind, -1, e[12] + Math.sin(a) * d, rand(6, 18), e[14] + Math.cos(a) * d, LEVEL.birdCall, rand(0.95, 1.05));
  }

  // --- cattle ---

  private updateCattle(ctx: AudioContext, herd: Herd, camera: THREE.Camera, dt: number) {
    const t = ctx.currentTime;
    const e = camera.matrixWorld.elements;
    const lx = e[12];
    const lz = e[14];

    // Voices follow the beast that's calling.
    this.voices = this.voices.filter((v) => !v.done);
    for (const v of this.voices) {
      if (v.animal < 0 || v.animal >= herd.count) continue;
      setPos(v.panner, herd.x[v.animal], v.height, herd.z[v.animal]);
    }

    // The mob's hooves and how often they call: ten times a second is plenty.
    this.mixTimer -= dt;
    if (this.mixTimer > 0) return;
    const step = 0.1 - this.mixTimer;
    this.mixTimer = 0.1;
    const mix = herdMix(herd, lx, lz);
    this.setHerdBed("herd-walk", mix.walk * LEVEL.herdWalk, mix.walkDir, lx, e[13], lz, t);
    this.setHerdBed("herd-run", mix.run * LEVEL.herdRun, mix.runDir, lx, e[13], lz, t);

    // Moos and bawls from the mob.
    if (Math.random() < mobCallRate(mix.near, mix.agitation) * step) {
      const i = this.chooseCaller(herd, lx, lz);
      if (i >= 0) this.cattleCall(ctx, herd, i);
    }

    // Mismothered calves bawl for their mothers, and the mothers answer.
    for (let i = 0; i < herd.count; i++) {
      if (!isMismotheredCalf(herd, i)) continue;
      if (Math.random() < CALF_BAWL_RATE * step && this.time - this.lastCall[i] > 1.5) {
        if (this.cattleCall(ctx, herd, i, "calf")) {
          const cow = herd.mother[i];
          if (cow >= 0 && Math.random() < COW_ANSWER_CHANCE) this.answers.push({ at: this.time + rand(0.6, 1.8), cow });
        }
      }
    }
    const due = this.answers.filter((a) => a.at <= this.time);
    this.answers = this.answers.filter((a) => a.at > this.time);
    for (const a of due) if (a.cow < herd.count) this.cattleCall(ctx, herd, a.cow, "cow");
  }

  private setHerdBed(name: BedName, level: number, dir: { x: number; z: number; focus: number }, lx: number, ly: number, lz: number, t: number) {
    const bed = this.beds.get(name);
    if (!bed) return;
    bed.gain.gain.setTargetAtTime(level, t, 0.35);
    if (bed.dry && bed.wet && bed.panner) {
      // Equal-power split between all-round and placed.
      bed.dry.gain.setTargetAtTime(Math.cos((dir.focus * Math.PI) / 2), t, 0.3);
      bed.wet.gain.setTargetAtTime(Math.sin((dir.focus * Math.PI) / 2), t, 0.3);
      setPos(bed.panner, lx + dir.x * 10, ly - 1.5, lz + dir.z * 10);
    }
  }

  /** A random beast in earshot, more likely the stirred-up ones; -1 if none. */
  private chooseCaller(herd: Herd, lx: number, lz: number): number {
    let best = -1;
    let bestScore = -1;
    for (let k = 0; k < 8; k++) {
      const i = Math.floor(Math.random() * herd.count);
      const d = Math.hypot(herd.x[i] - lx, herd.z[i] - lz);
      if (d > 160 || this.time - this.lastCall[i] < 4) continue;
      const score = (0.25 + herd.agitation[i]) * Math.random();
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    return best;
  }

  private cattleCall(ctx: AudioContext, herd: Herd, i: number, as?: "calf" | "cow"): boolean {
    const calf = herd.mother[i] >= 0;
    const kind: Kind = as ?? (calf ? "calf" : herd.agitation[i] > 0.45 ? "bawl" : "moo");
    // Calves a bit higher; big beasts a bit lower.
    const rate = (calf ? rand(1.05, 1.25) : rand(0.9, 1.04)) / Math.sqrt(Math.max(0.5, herd.size[i]));
    const ok = this.playVoice(ctx, kind, i, herd.x[i], calf ? 0.9 : 1.4, herd.z[i], 1, Math.min(1.4, rate));
    if (ok) this.lastCall[i] = this.time;
    return ok;
  }

  /** A call placed in 3D. False if no voice was free (or the sound isn't loaded). */
  private playVoice(ctx: AudioContext, kind: Kind, animal: number, x: number, y: number, z: number, gain: number, rate: number): boolean {
    if (this.voices.length >= MAX_VOICES) return false;
    const buffer = this.buffers.get(pick(ONE_SHOTS[kind]));
    if (!buffer) return false;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = gain;
    const panner = ctx.createPanner();
    panner.panningModel = "HRTF";
    panner.distanceModel = "inverse";
    panner.refDistance = 6;
    panner.rolloffFactor = 1;
    panner.maxDistance = 500;
    setPos(panner, x, y, z);
    src.connect(g).connect(panner).connect(this.cattleBus!);
    const v: Voice = { src, panner, animal, height: y, done: false };
    src.onended = () => {
      v.done = true;
      panner.disconnect();
    };
    src.start(t);
    this.voices.push(v);
    return true;
  }

  // --- the horse ---

  private updateHorse(ctx: AudioContext, speed: number, dt: number) {
    const now = ctx.currentTime;
    const p = hoofPattern(speed);
    // Hard work leaves it blowing afterwards.
    const working = p && (p.gait === "canter" || p.gait === "gallop") ? 1 : 0;
    this.exertion = Math.min(1, Math.max(0, this.exertion + (working ? dt / 25 : -dt / 40)));

    this.nextSnort -= dt;
    if (this.nextSnort <= 0) {
      const settling = !working && this.exertion > 0.3;
      this.nextSnort = settling ? rand(3, 6) : rand(9, 22);
      if (!working) this.oneShot(ctx, settling && Math.random() < 0.5 ? "breath" : "snort", now, settling ? 0.5 : 0.35, rand(0.95, 1.05));
    }

    if (!p) {
      this.strideStart = null;
      return;
    }
    if (this.strideStart === null || this.strideStart < now - 0.5) {
      this.strideStart = now + 0.03;
      this.beat = 0;
    }
    for (let guard = 0; guard < 16; guard++) {
      const b = p.beats[this.beat];
      const at = this.strideStart + b.at / p.hz;
      if (at > now + LOOKAHEAD) break;
      const when = Math.max(now, at);
      this.oneShot(ctx, "hoof", when, p.gain * b.gain * rand(0.8, 1), rand(0.82, 0.98));
      if (this.beat === 0) {
        // Saddle creak, and at the gallop a breath on every stride.
        const creak = { walk: 0.45, trot: 0.7, canter: 0.6, gallop: 0.4 }[p.gait];
        if (Math.random() < creak) this.oneShot(ctx, "creak", when + rand(0.02, 0.08), rand(0.12, 0.25) * (p.gait === "trot" ? 1.3 : 1), rand(0.9, 1.1));
        if (p.gait === "gallop" && Math.random() < 0.7) this.oneShot(ctx, "snort", when + 0.5 / p.hz, 0.1, rand(1.05, 1.2), 0.35);
      }
      this.beat++;
      if (this.beat >= p.beats.length) {
        this.beat = 0;
        this.strideStart += 1 / p.hz;
      }
    }
  }

  /** A sound from the horse (not placed: it's right under you). */
  private oneShot(ctx: AudioContext, kind: Kind, when: number, gain: number, rate: number, maxLength?: number) {
    const buffer = this.buffers.get(pick(ONE_SHOTS[kind]));
    if (!buffer || !this.horseBus) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(this.horseBus);
    src.start(when);
    if (maxLength) {
      // Just the start of it, faded out.
      g.gain.setValueAtTime(gain, when + maxLength * 0.6);
      g.gain.linearRampToValueAtTime(0, when + maxLength);
      src.stop(when + maxLength + 0.02);
    }
    src.onended = () => g.disconnect();
  }
}

function setPos(p: PannerNode, x: number, y: number, z: number) {
  if (p.positionX) {
    p.positionX.value = x;
    p.positionY.value = y;
    p.positionZ.value = z;
  } else {
    p.setPosition(x, y, z);
  }
}

/** One soundscape for the whole app: unlocked from the Ride click, driven by <Soundscape> in the scene. */
export const soundscape = new Soundscape();
