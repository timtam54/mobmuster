import { useMemo, type ReactNode } from "react";
import WalkthroughPlayer, { type WalkStep } from "./WalkthroughPlayer";
import { useWalkthroughDevice, type WalkthroughDevice } from "./useWalkthroughDevice";
import {
  AboveScreen,
  ControllersScreen,
  controllerRects,
  HandsScreen,
  Flick,
  HerdScreen,
  herdRects,
  VideoShot,
  hudRect,
  obsRect,
  replayLayout,
  ReplayScreen,
  resultLayout,
  ResultScreen,
  RideScreen,
  setupLayout,
  SetupScreen,
  startLayout,
  StartScreen,
  VideosScreen,
  vrButtonRects,
  VrBrowserScreen,
  VrEyesScreen,
  VrHomeScreen,
  vrIconRect,
  vrPanelRect,
  VrSaddleScreen,
  WhoScreen,
  whoLayout,
  type Rect,
} from "./screens";

/**
 * The walkthrough of the whole trainer: who's riding, the start screen and Muster setup, the skill
 * exercises, riding (the corner panel, the coach, blow-outs, the view from above), after the muster
 * (what cost you stars, watching it back, your best), Clancy's videos and observations, and VR on the
 * Meta Quest (the Muster icon, Ride in VR, the controllers, reins and handlebars, the info panel).
 * Computer only: the trainer is for a VR headset, or a computer without one, not phones. (The screens
 * still take a phone flag from when there was a phone version; it's always false now.)
 * Screens are hand-built copies in screens.tsx.
 */

const mid = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const pad = (r: Rect, n = 6): Rect => ({ x: r.x - n, y: r.y - n, w: r.w + 2 * n, h: r.h + 2 * n });
/** Ease in on a box (scale z), ring it, and optionally click it. */
const on = (r: Rect, z: number, click = false) => ({ focus: { ...mid(r), scale: z }, ring: pad(r), ...(click ? { click: mid(r) } : {}) });

function screens(p: boolean): Record<string, ReactNode> {
  return {
    who: <WhoScreen p={p} />,
    start: <StartScreen p={p} />,
    startBest: <StartScreen p={p} best />,
    setup: <SetupScreen p={p} />,
    setupSkill: <SetupScreen p={p} skill />,
    ride: <RideScreen p={p} />,
    rideTip: (
      <RideScreen
        p={p}
        tip="Fresh mob: hold them up and let every one of them have a look at you. Then ring them: pick up any bubble that comes off the edge and carry it round the mob."
      />
    ),
    rideBolt: (
      <RideScreen
        p={p}
        message={{ text: "A weaner's broken out on your left!", bad: true }}
        tip="One's blown out on your left. Don't chase it. One or two blowing out isn't a big deal: let it stand off and settle."
      />
    ),
    rideWalk: (
      <RideScreen
        p={p}
        stage="walking on"
        strung
        tip="The lead's getting fat. Keep that wing skinny, or you won't be able to roll the lead if it gets fast."
      />
    ),
    above: <AboveScreen p={p} />,
    flickRing: <Flick name="ring" />,
    flickWalk: <Flick name="walk" />,
    result: <ResultScreen p={p} />,
    replay: <ReplayScreen p={p} />,
    replay2: <ReplayScreen p={p} scrubbed />,
    videos: <VideosScreen p={p} />,
    herdTop: <HerdScreen p={p} shot="top" />,
    herdFlighty: <HerdScreen p={p} shot="flighty" />,
    herdHabits: <HerdScreen p={p} shot="habits" />,
    herdOff: <HerdScreen p={p} shot="off" />,
    habitVideo: <VideoShot p={p} />,
    vrHome: <VrHomeScreen p={p} />,
    vrBrowser: <VrBrowserScreen p={p} />,
    vrEyes: <VrEyesScreen p={p} />,
    vrSaddle: <VrSaddleScreen p={p} />,
    vrControllers: <ControllersScreen p={p} />,
    vrStick: <ControllersScreen p={p} hl={["lstick"]} />,
    vrYB: <ControllersScreen p={p} hl={["y", "b"]} />,
    vrAX: <ControllersScreen p={p} hl={["a", "x"]} />,
    vrClicks: <ControllersScreen p={p} hl={["lstick", "rstick"]} />,
    vrGrips: <ControllersScreen p={p} hl={["lgrip", "rgrip"]} />,
    vrReins: <HandsScreen p={p} kind="reins" />,
    vrBars: <HandsScreen p={p} kind="bars" />,
    vrPause: (
      <VrSaddleScreen
        p={p}
        title="Paused"
        lines={[
          "A: ride with reins → thumbstick",
          "Left stick click: view from above",
          "Right stick click: coach voice → text",
          "B: ride on  ·  Y: recentre  ·  X: leave VR",
        ]}
      />
    ),
    vrDrag: <VrSaddleScreen p={p} ray />,
    vrDragged: <VrSaddleScreen p={p} ray moved />,
  };
}

function steps(p: boolean): WalkStep[] {
  const S = startLayout(p);
  const U = setupLayout(p);
  const Rs = resultLayout(p);
  const Rp = replayLayout(p);
  const C = controllerRects(p);
  const vrb = vrButtonRects(p);
  const who = whoLayout(p)[0].r;
  const Hd = herdRects(p);
  const z = p ? 1.25 : 1.6; // zoom on a card or button
  const zw = p ? 1.1 : 1.3; // zoom on a wide part
  return [
    // --- Getting started
    { screen: "who", caption: "Pick who's riding", detail: "Clancy, Johno, Pete or Tim. Your herd settings, choices and progress follow you to any device.", ...on(who, z, true), duration: 7000 },
    { screen: "start", caption: "The start screen", detail: "Ride out to the mob, settle them, and walk them quietly through the gate into the yard." },
    { screen: "start", caption: "New to it? Watch Clancy show you how", detail: "A 4-minute muster the game rides itself, with Clancy explaining each step. Its Steps button lists them.", ...on(S.demo, z) },
    { screen: "start", caption: "Horse, motorbike or on foot", ...on(S.riders, z) },
    { screen: "start", caption: "Open Muster setup", detail: "Make it easier or harder.", ...on(S.setup, z, true) },
    { screen: "setup", caption: "Paddock muster or yard work", detail: "Gather the mob and walk them in, or start in the holding yard and put them through the narrow gate.", ...on(U.exercise, zw) },
    { screen: "setup", caption: "Mob size, timber, rocks and yards", detail: "Up to 250 head. Timber hides you from the cattle; ride into a tree or rock at speed and you crash.", focus: { ...mid({ ...U.mob, h: U.yards.y + U.yards.h - U.mob.y }), scale: zw }, ring: pad({ ...U.mob, h: U.yards.y + U.yards.h - U.mob.y }) },
    { screen: "setup", caption: "Or practise one skill", detail: "Ring a fresh mob, roll a fast lead, through a tight gate, or mother up a mob: each short, on an open paddock.", ...on(U.skills, zw, true) },
    { screen: "setupSkill", caption: "Ring a fresh mob", detail: "Done when the mob's settled. A quiet job takes under 8 minutes.", ...on(U.skills, zw) },
    { screen: "start", caption: "The coach: off, tips on screen, or Clancy's voice", detail: p ? "Tap to switch." : "O, T or V while riding.", ...on(S.coach, p ? 1.4 : 1.8) },
    { screen: "start", caption: "Ride", detail: "A short fly-over shows the mobs, the gate and the yards, then drops you into the saddle.", ...on(S.ride, z, true) },

    // --- Riding
    { screen: "ride", caption: "In the saddle", detail: p ? "Thumb stick: up to go, back to slow, sideways to steer. Drag anywhere else to look." : "Arrow keys or W/A/S/D to ride, the mouse to look around." },
    { screen: "flickRing", caption: "Ringing a fresh mob", detail: "Ride round them and pick up anything that spills off the edge.", duration: 4500 },
    { screen: "ride", caption: "The corner panel", detail: "Yarded and the goal, time and speed, which way the gate is, blow-outs and ones brought back, and how settled the mob is.", ...on(hudRect(p), p ? 1.3 : 1.7) },
    { screen: "rideTip", caption: "The coach talks you through it", detail: "In Clancy's own voice, from his course videos. It follows the stage: ringing a fresh mob first." },
    { screen: "rideBolt", caption: "One blows out: don't chase it", detail: "Let it stand off and settle, then sneak round it. Chase it and it comes back bolder." },
    { screen: "flickWalk", caption: "Then walk them on", detail: "Settled, strung out and walking towards the gate.", duration: 4500 },
    { screen: "rideWalk", caption: "Walking on: different advice", detail: "Once they're settled and moving, the coach watches the lead, the wings, the tail and any pulling up to feed.", ...on(hudRect(p), p ? 1.3 : 1.7) },
    { screen: "above", caption: p ? "Tap Gate for a view from above" : "Press G for a view from above", detail: "The muster pauses: you, the mobs with their head counts, the gate and the yards." },

    // --- After the muster
    { screen: "result", caption: "Scored on how quietly you did it", detail: "Getting them in matters, but chasing and blow-outs count against you." },
    { screen: "result", caption: "What cost you stars", detail: "Worst first, with Clancy's advice for the worst one.", ...on(Rs.costs, zw) },
    { screen: "result", caption: "Watch it back from above", ...on(Rs.replay, z, true) },
    { screen: "replay", caption: "Your muster, replayed", detail: "You and your track in blue; the cattle from calm (green) to stirred up (red)." },
    { screen: "replay", caption: "Where it went wrong", detail: "Markers where they blew out, were turned back or chased, and where you crashed.", ...on(Rp.marker, p ? 1.5 : 2) },
    { screen: "replay2", caption: "Speed it up, or drag to any moment", detail: "The ticks on the timeline show when each thing happened.", ...on(Rp.timeline, zw, true) },
    { screen: "startBest", caption: "Your progress", detail: "Your best stars and recent results for each exercise.", ...on(S.best, z) },

    // --- Clancy's videos
    { screen: "start", caption: "Modelling Cattle from Videos", detail: "Each of Clancy's videos: his point, his words, and how the game's cattle match it.", ...on(S.videos, z, true) },
    { screen: "videos", caption: "Clancy's observations", detail: "Things he's told us that aren't in a video, and how the game matches them. Each is a habit you can switch on or off in Herd settings.", ...on(obsRect(p), zw) },

    // --- Herd settings and habits
    { screen: "start", caption: "Herd settings: how the cattle behave", detail: "Tune the herd, or switch habits on and off. It saves to your name.", ...on(S.herd, z, true) },
    { screen: "herdTop", caption: "Simple or Advanced", detail: "Simple: a few plain sliders. Advanced: every setting, with what it does.", ...on(Hd.mode, p ? 1.3 : 1.7) },
    { screen: "herdTop", caption: "Start from a preset", detail: "Clancy's settings, quiet weaners, a fresh mob, or a big mob of cows.", ...on(Hd.presets, p ? 1.2 : 1.5) },
    { screen: "herdFlighty", caption: "Point at a setting: the map shows what it does", detail: "Here, how flighty they are: each animal's flight zone, fresh cattle in orange.", focus: { ...mid(Hd.map), scale: p ? 1.1 : 1.15 }, ring: pad(Hd.slider) },
    { screen: "herdHabits", caption: "Habits: the behaviours Clancy describes", detail: "Ringing, rolling the lead, mothering, drifting to water and shade, mobs merging and more.", ...on(Hd.habits, p ? 1.05 : 1.2) },
    { screen: "herdHabits", caption: "Switch a habit off", detail: "Here, mothering: the cows stop going back for lost calves.", ...on(Hd.sw, p ? 1.6 : 2, true) },
    { screen: "herdOff", caption: "Off: watch what changes", detail: "Handy for seeing what a habit is doing. Switch it back on, or press reset all.", ...on(Hd.row.x < Hd.sw.x ? { x: Hd.row.x, y: Hd.row.y, w: Hd.sw.x + Hd.sw.w - Hd.row.x, h: Hd.row.h } : Hd.sw, p ? 1.4 : 1.8) },
    { screen: "herdHabits", caption: "Its name opens Clancy's video", ...on(Hd.row, p ? 1.5 : 1.9, true) },
    { screen: "habitVideo", caption: "Clancy on mothering up", detail: "His video, his point in a few lines, and his own words: click a quote to jump to that moment." },

    // --- VR
    { screen: "vrHome", caption: "In the VR headset: the Muster icon", detail: "Press the Meta button (∞) on the right controller and scroll to the bottom of the screen.", ...on(vrIconRect(p), p ? 1.5 : 1.8, true) },
    { screen: "vrBrowser", caption: "Choose how to ride in VR", detail: "The thumbstick, or with your hands: reins on the horse, handlebars on the bike, walking round the room on foot.", ...on(vrb.choice, p ? 1.4 : 2) },
    { screen: "vrBrowser", caption: "Ride in VR", detail: "This button only shows in the headset's browser.", ...on(vrb.vr, p ? 1.4 : 2, true) },
    { screen: "vrEyes", caption: "Each eye gets its own picture", detail: "So you see real depth: how far off a beast is, how close the wing is." },
    { screen: "vrSaddle", caption: "In the saddle, all round you", detail: "Look about with your head. The info panel sits low and to the left; at first it shows the main buttons." },
    { screen: "vrControllers", caption: "The controllers", detail: "Left and right, each with a thumbstick, two buttons, a grip and a trigger." },
    { screen: "vrStick", caption: "Left thumbstick: ride", detail: "Forward to go on, back to check, sideways to rein. On foot, push it right out to run.", ...on(C.lstick, p ? 1.6 : 2) },
    { screen: "vrYB", caption: "Y recentres, B pauses", detail: "Y: wherever you're facing becomes straight ahead over the ears. B: pause, and the panel lists every button.", focus: { ...mid({ x: C.y.x, y: C.y.y, w: C.b.x + C.b.w - C.y.x, h: C.y.h }), scale: p ? 1.2 : 1.3 } },
    { screen: "vrAX", caption: "A shows the info, X leaves VR", detail: "No text in your view while you ride, unless you want it.", focus: { ...mid({ x: C.x.x, y: C.x.y, w: C.a.x + C.a.w - C.x.x, h: C.x.h }), scale: p ? 1.2 : 1.3 } },
    { screen: "vrClicks", caption: "Click a thumbstick in", detail: "Left: the view from above. Right: the coach, voice, text or off." },
    { screen: "vrGrips", caption: "Ride with your hands", detail: "Choose Reins (or Handlebars) under Ride in VR, then hold both grips to take them up." },
    { screen: "vrReins", caption: "Reins", detail: "Pull one hand back to turn, both back to check or stop, push both forward to go on." },
    { screen: "vrBars", caption: "Handlebars", detail: "Turn them like real bars, twist the right grip back for throttle, squeeze a trigger to brake." },
    { screen: "vrPause", caption: "B pauses: every button on one panel", detail: "A switches between the thumbstick and your hands.", ...on(vrPanelRect(p), p ? 1.3 : 1.7) },
    { screen: "vrDrag", caption: "Move the panel out of the way", detail: "Point at it, hold the trigger and drag it anywhere. It stays where you put it.", ...on(vrPanelRect(p), p ? 1.1 : 1.2, true) },
    { screen: "vrDragged", caption: "And you're mustering", detail: "Your settings and progress save to your name, so you can carry on at the computer." },
  ];
}

export default function MusterWalkthrough({
  device = "browser",
  autoStart = false,
  popup = false,
  onExit,
}: {
  device?: WalkthroughDevice;
  autoStart?: boolean;
  popup?: boolean;
  onExit?: () => void;
}) {
  const dev = useWalkthroughDevice(device);
  const phone = dev === "phone";
  // Built once per version: a new steps list each render would restart the step's timeline.
  const st = useMemo(() => steps(phone), [phone]);
  const sc = useMemo(() => screens(phone), [phone]);
  if (!dev) return null; // width not known yet: nothing flashes or autostarts
  return (
    <WalkthroughPlayer
      key={dev}
      device={dev}
      steps={st}
      screens={sc}
      title="How the mustering trainer works"
      url="mango-mushroom-0c7c12010.5.azurestaticapps.net"
      autoStart={autoStart}
      popup={popup}
      onExit={onExit}
      intro={{ title: "How the mustering trainer works", subtitle: "Riding, Clancy's coaching, the exercises, watching it back, and VR" }}
    />
  );
}
