import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import CattleLab from "./debug/CattleLab";
import HerdDebug from "./debug/HerdDebug";
import MusterApp from "./game/MusterApp";
import VideoLibrary from "./videos/VideoLibrary";
import "./index.css";

// No router needed: the game, plus developer pages (herd tuning, cattle gaits, and in dev the bike sound lab).
const path = window.location.pathname.replace(/\/$/, "");
const SoundLab = import.meta.env.DEV ? lazy(() => import("./debug/SoundLab")) : null;
const App =
  path === "/debug"
    ? HerdDebug
    : path === "/cattle"
      ? CattleLab
      : path === "/videos"
        ? VideoLibrary
        : path === "/sound" && SoundLab
          ? SoundLab
          : MusterApp;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Suspense fallback={null}>
      <App />
    </Suspense>
  </StrictMode>,
);
