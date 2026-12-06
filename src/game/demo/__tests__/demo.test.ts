import { beforeAll, describe, expect, it } from "vitest";
import { advanceSession, createSession } from "../../session";
import { DemoRunner } from "../DemoRunner";
import { DEMO_HERD, DEMO_SEED, DEMO_STEPS } from "../demoScript";

beforeAll(() => {
  // Node has no Audio: behave like a missing voice-over file (caption only).
  class SilentAudio {
    muted = false;
    preload = "";
    private listeners: Record<string, (() => void)[]> = {};
    addEventListener(k: string, f: () => void) {
      (this.listeners[k] ??= []).push(f);
    }
    play() {
      return Promise.reject(new Error("no audio in tests"));
    }
    pause() {}
  }
  (globalThis as unknown as { Audio: unknown }).Audio = SilentAudio;
});

describe("guided demo", () => {
  it("plays every step and finishes with the mob yarded", async () => {
    const s = createSession("horse", DEMO_SEED, DEMO_HERD);
    const runner = new DemoRunner(s);
    s.driver = (dt) => runner.tick(dt);
    const log: string[] = [];
    let last = -1;
    const dt = 1 / 30;
    let t = 0;
    // Let the rejected play() promises settle so the runner sees "no voice".
    await Promise.resolve();
    while (!runner.finished && t < 900) {
      advanceSession(s, dt);
      t += dt;
      const v = runner.view();
      if (v.index !== last) {
        let yarded = 0;
        for (let i = 0; i < s.herd.count; i++) yarded += s.herd.yarded[i];
        log.push(`${t.toFixed(0).padStart(4)}s  ${v.index + 1}. ${DEMO_STEPS[v.index].id.padEnd(9)} yarded ${yarded}  bolts ${s.herd.brk.stats.breaks} strays ${s.herd.brk.stats.escaped} fetched ${s.herd.brk.stats.fetched}`);
        last = v.index;
        await Promise.resolve();
      }
    }
    let yarded = 0;
    for (let i = 0; i < s.herd.count; i++) yarded += s.herd.yarded[i];
    log.push(`done ${runner.finished} at ${t.toFixed(0)}s real, yarded ${yarded}/${s.herd.count}`);
    process.stderr.write(log.join("\n") + "\n");
    expect(runner.finished).toBe(true);
    expect(yarded / s.herd.count).toBeGreaterThan(0.7);
  }, 120000);
});
