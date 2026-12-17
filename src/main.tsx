import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import CattleLab from "./debug/CattleLab";
import HerdDebug from "./debug/HerdDebug";
import MusterApp from "./game/MusterApp";
import VideoLibrary from "./videos/VideoLibrary";
import WalkthroughPage from "./walkthrough/WalkthroughPage";
import { HAS_WEBGL } from "./game/device";
import { NoWebGL } from "./game/NoWebGL";
import { startProfileSync } from "./game/profile";
import "./index.css";

// No router needed: the game, plus developer pages (herd tuning, cattle gaits, and in dev the bike sound lab).
const path = window.location.pathname.replace(/\/$/, "");
const SoundLab = import.meta.env.DEV
  ? lazy(() => import("./debug/SoundLab"))
  : null;
// Pages that draw 3D show a clear message, not a black screen, when the browser can't.
const needs3D = path !== "/videos" && path !== "/sound" && path !== "/debug" && path !== "/walkthrough" && path !== "/demo";
const App =
  needs3D && !HAS_WEBGL
    ? NoWebGL
    : path === "/debug"
      ? HerdDebug
      : path === "/cattle"
        ? CattleLab
        : path === "/videos"
          ? VideoLibrary
          : path === "/walkthrough" || path === "/demo"
            ? WalkthroughPage
          : path === "/sound" && SoundLab
            ? SoundLab
            : MusterApp;

// Save the chosen person's settings to the server as they change, on every page.
startProfileSync();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Suspense fallback={null}>
      <App />
    </Suspense>
  </StrictMode>,
);
