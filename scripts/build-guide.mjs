// Builds each page's help popup (static/*-guide.html and the game's static/guide.html) from
// docs/guide/*template.html, filling {{CFG}} with every setting in src/sim/config.ts.
// Run: npm run guide
import fs from "node:fs";

const src = fs.readFileSync("src/sim/config.ts", "utf8");
const iface = src.slice(src.indexOf("export interface HerdConfig"), src.indexOf("export const HERD_CONFIG"));
const vals = src.slice(src.indexOf("export const HERD_CONFIG"), src.indexOf("export function cloneConfig"));
const extra = JSON.parse(fs.readFileSync("docs/guide/setting-notes.json", "utf8"));

const rows = [];
let section = "General";
let doc = "";
for (const line of iface.split("\n")) {
  const sec = line.match(/^\s*\/\/ --- (.+?) ---/);
  if (sec) { section = sec[1]; continue; }
  const one = line.match(/^\s*\/\*\*\s*(.+?)\s*\*\/\s*$/);
  if (one) { doc = one[1]; continue; }
  const open = line.match(/^\s*\/\*\*\s*(.*)$/);
  if (open && !line.includes("*/")) { doc = open[1]; continue; }
  const mid = line.match(/^\s*\*\s?(.*?)(\*\/)?\s*$/);
  if (mid && !/^\s*\w+:/.test(line)) { if (mid[1] && !mid[1].startsWith("/")) doc += " " + mid[1].replace(/\*\/$/, ""); continue; }
  const f = line.match(/^\s*(\w+):\s*([^;]+);/);
  if (f) {
    const v = vals.match(new RegExp("\\n\\s*" + f[1] + ":\\s*([^,\\n]+),"));
    rows.push({ section, key: f[1], value: v ? v[1].trim() : "", doc: (doc.trim() || extra[f[1]] || "").trim() });
    doc = "";
  }
}

const names = {
  General: "Mob make-up and start",
  speeds: "Speeds and turning",
  "drive (wanting to move)": "Drive: wanting to move",
  "steering weights": "Steering and flocking",
  "flight zone and point of balance": "Flight zone and point of balance",
  "agitation (what splits a mob)": "Agitation: what splits a mob",
  "breakaways (see breakaway.ts)": "Breakaways",
  'milling ("ringing")': "Milling (ringing)",
  "fences, gate, yard": "Fences, gate and yard",
};
const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
let html = "";
let cur = null;
for (const r of rows) {
  if (r.section !== cur) {
    if (cur !== null) html += "</tbody></table></div>\n";
    cur = r.section;
    html += `<h3 class="cfg-h">${esc(names[cur] ?? cur)}</h3><div class="tablewrap"><table class="cfg"><thead><tr><th>Setting</th><th class="num">Default</th><th>What it does</th></tr></thead><tbody>\n`;
  }
  html += `<tr><td><code>${r.key}</code></td><td class="num"><code>${esc(r.value)}</code></td><td>${esc(r.doc)}</td></tr>\n`;
}
html += "</tbody></table></div>\n";

const missing = rows.filter((r) => !r.doc).map((r) => r.key);
if (missing.length) console.warn("Settings with no description (add to docs/guide/setting-notes.json):", missing.join(", "));

// A full standalone page (the templates are the body content).
const wrap = (page) =>
  page.startsWith("<!doctype")
    ? page
    : `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n</head>\n<body>\n${page}\n</body>\n</html>\n`;
// Each page's help (its "?" button): built from docs/guide/<name>-template.html.
const PAGES = [
  ["template", "guide"], // the game's Help
  ["herd-template", "herd-guide"], // Herd settings
  ["videos-template", "videos-guide"], // Modelling Cattle from Videos
  ["cattle-template", "cattle-guide"], // the cattle lab
];
for (const [src, out] of PAGES) {
  const page = fs.readFileSync(`docs/guide/${src}.html`, "utf8").replace("{{CFG}}", html).replace("{{COUNT}}", String(rows.length));
  fs.writeFileSync(`static/${out}.html`, wrap(page));
}
console.log(`static/{${PAGES.map((p) => p[1]).join(",")}}.html written: ${rows.length} settings`);
