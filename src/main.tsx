import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import CattleLab from "./debug/CattleLab";
import HerdDebug from "./debug/HerdDebug";
import MusterApp from "./game/MusterApp";
import "./index.css";

// No router needed: the game, plus two developer pages (herd tuning, cattle gaits).
const path = window.location.pathname.replace(/\/$/, "");
const App = path === "/debug" ? HerdDebug : path === "/cattle" ? CattleLab : MusterApp;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
