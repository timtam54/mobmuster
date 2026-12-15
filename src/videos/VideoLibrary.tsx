import { useEffect, useMemo, useRef, useState } from "react";
import { GuidePopup } from "@/src/game/GuidePopup";

/**
 * Clancy's video library: every training video, beside his point, his own
 * words (click a quote to jump there), and how the game's cattle model uses
 * it. Videos and notes come from the JobSafePro API (VidRec and VidNote).
 */

const API = "https://jobsafeproapi.azurewebsites.net/api";

interface VidRec {
  id: number;
  title: string | null;
  url: string | null;
  schoolid: number | null;
  ordr: number | null;
}

interface NoteSummary {
  vidrecid: number;
  summary: string | null;
  coverage: string | null;
}

interface Note extends NoteSummary {
  transcript: string | null;
  gamenotes: string | null;
}

interface GameNotes {
  quotes?: { t: string; text: string }[];
  /** Measured from the footage itself (cattle and rider tracked frame by frame). */
  videoShows?: {
    summary?: string;
    measured?: { what: string; video: string; game: string; verdict: string }[];
  };
  inGame?: { behaviour: string; how: string; settings?: string[] }[];
  gaps?: string;
  tryIt?: string;
}

interface Video {
  id: number;
  title: string;
  url: string;
  thumb: string;
  topic: string;
}

/**
 * Things Clancy has told us from experience that aren't in a particular video. Each is modelled in
 * the game and has a habit switch on the herd settings page, which links here (/videos?obs=<id>).
 */
const OBSERVATIONS: { id: string; title: string; said: string; game: string; habit: string }[] = [
  {
    id: "leave-water-shade",
    title: "Once they're moving, they leave the trees and the water",
    said:
      "They might start in the timber or at the water, but once you start moving them they come out and walk away from it. They don't keep going back into the trees, or ring round the water.",
    game:
      "Being worked spreads through the whole mob, not just the cattle near you, and a mob walking on keeps walking. So a mob you're moving walks past water and shade. Only cattle that have been left alone drift back to them.",
    habit: "Leave water and shade once moving",
  },
  {
    id: "mobs-merge",
    title: "Mobs within about 80 m draw into one",
    said: "When cattle get within 80 m of one another, the mobs tend to merge: they draw together into one mob.",
    game: "Cattle left alone walk towards another mob within 80 m, so mobs near each other join up into one.",
    habit: "Mobs merge within 80 m",
  },
];

/** Topics, matched on the title, in the order they're listed. */
const TOPICS: [string, RegExp][] = [
  ["Ringing and settling", /ring|settl|connected|bounc|fresh mob|breaking in|break in/i],
  ["Weaners and breakaways", /weaner|wearer|break|bubble|cheeky|heifer/i],
  ["Lead, wing and point", /lead|wing|point|lean|strung|shape|cut|drift|feeding|momentum|tail|walk/i],
  ["Gates", /gate|gateway|cnr|crn|thinning/i],
  ["Yards and penning", /yard|pen|cooler|handling|back yard|slippery/i],
  ["Timber", /timber/i],
  ["Mothering", /mother|muttered|breeder|water/i],
];

function topicOf(title: string): string {
  // Gates, yards, timber and mothering are specific, so check them before the broad ones.
  for (const name of ["Timber", "Mothering", "Gates", "Yards and penning"]) {
    if (TOPICS.find(([n]) => n === name)![1].test(title)) return name;
  }
  for (const [name, re] of TOPICS) if (re.test(title)) return name;
  return "Other";
}

/** The video file a link points to (links differ only in their access token). */
function filePath(url: string): string {
  const q = url.indexOf("?");
  return q >= 0 ? url.slice(0, q) : url;
}

function seconds(t: string): number {
  const [m, s] = t.split(":").map(Number);
  return m * 60 + (s || 0);
}

const COVERAGE: Record<string, { label: string; className: string }> = {
  modelled: { label: "In the game", className: "bg-emerald-600 text-white" },
  partial: { label: "Partly in the game", className: "bg-amber-500 text-black" },
  "not yet": { label: "Not in the game yet", className: "bg-stone-600 text-stone-100" },
};

export default function VideoLibrary() {
  const [helpOpen, setHelpOpen] = useState(false);
  const [videos, setVideos] = useState<Video[] | null>(null);
  const [notes, setNotes] = useState<Map<string, NoteSummary>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Video | null>(null);
  // One of Clancy's observations (no video), when chosen or linked to with ?obs=<id>.
  const [obs, setObs] = useState<string | null>(() => new URLSearchParams(window.location.search).get("obs"));
  const observation = OBSERVATIONS.find((o) => o.id === obs) ?? null;
  const [note, setNote] = useState<Note | null | "none">(null);
  const [filter, setFilter] = useState("");
  const [attempt, setAttempt] = useState(0);
  const player = useRef<HTMLVideoElement>(null);

  // The video list and the note summaries.
  useEffect(() => {
    let live = true;
    Promise.all([
      fetch(`${API}/vidrec/school/0`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`videos: ${r.status}`)))),
      fetch(`${API}/vidnote`).then((r) => (r.ok ? r.json() : [])),
    ])
      .then(([recs, sums]: [VidRec[], NoteSummary[]]) => {
        if (!live) return;
        // One entry per video file (the same video is in several courses).
        const byFile = new Map<string, Video>();
        const fileOfRec = new Map<number, string>();
        // Linked straight to a video (e.g. from a habit on the herd settings page): /videos?v=<VidRec id>.
        const wanted = Number(new URLSearchParams(window.location.search).get("v"));
        for (const r of [...recs].sort((a, b) => a.id - b.id)) {
          // Skip empty and test records.
          if (!r.url || /^\s*test\b/i.test(r.title ?? "")) continue;
          const f = filePath(r.url);
          fileOfRec.set(r.id, f);
          if (byFile.has(f)) continue;
          const title = (r.title ?? "Untitled").replace(/^FBResize - /, "").trim();
          byFile.set(f, {
            id: r.id,
            title,
            url: r.url,
            thumb: `https://rssblob.blob.core.windows.net/rssimage/thumb${r.id}${r.id > 25 ? ".jpg" : ".png"}`,
            topic: topicOf(title),
          });
        }
        const noteByFile = new Map<string, NoteSummary>();
        for (const n of sums) {
          const f = fileOfRec.get(n.vidrecid);
          if (f) noteByFile.set(f, n);
        }
        setVideos([...byFile.values()]);
        setNotes(noteByFile);
        setError(null);
        // The same video can be in several courses: open it whichever record the link names.
        const linked = wanted ? byFile.get(fileOfRec.get(wanted) ?? "") : undefined;
        if (linked) {
          setNote(null);
          setSelected(linked);
        }
      })
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [attempt]);

  // The full note for the chosen video.
  useEffect(() => {
    if (!selected) return;
    let live = true;
    fetch(`${API}/vidnote/${selected.id}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((n: Note | null) => live && setNote(n ?? "none"))
      .catch(() => live && setNote("none"));
    return () => {
      live = false;
    };
  }, [selected]);

  const choose = (v: Video) => {
    setObs(null);
    setNote(null);
    setSelected(v);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const grouped = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = (videos ?? []).filter((v) => !q || v.title.toLowerCase().includes(q));
    const order = [...TOPICS.map(([n]) => n), "Other"];
    return order
      .map((topic) => ({ topic, items: list.filter((v) => v.topic === topic) }))
      .filter((g) => g.items.length > 0);
  }, [videos, filter]);

  const game: GameNotes | null =
    note && note !== "none" && note.gamenotes
      ? (() => {
          try {
            return JSON.parse(note.gamenotes) as GameNotes;
          } catch {
            return null;
          }
        })()
      : null;
  const cov = note && note !== "none" && note.coverage ? COVERAGE[note.coverage] : null;

  return (
    <div className="min-h-screen bg-[#1f1e1a] font-sans text-stone-200">
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-stone-800 bg-[#1f1e1a]/95 px-4 py-3 backdrop-blur-sm">
        <a href="/" className="rounded-full bg-amber-500 px-3 py-1.5 text-sm font-semibold text-black hover:bg-amber-400">
          ← Back to the game
        </a>
        <h1 className="text-lg font-semibold">Modelling Cattle from Videos</h1>
        <span className="hidden text-sm text-stone-400 sm:inline">Clancy's training videos, and how the game's cattle use them</span>
        <button
          type="button"
          onClick={() => setHelpOpen(true)}
          className="ml-auto rounded-full bg-stone-700 px-3 py-1.5 text-sm font-semibold hover:bg-stone-600"
        >
          ? What the footage showed
        </button>
      </header>
      {helpOpen && <GuidePopup page="/videos-guide.html" title="What the footage showed" onClose={() => setHelpOpen(false)} />}

      <div className="mx-auto flex max-w-7xl flex-col gap-6 p-4 lg:flex-row">
        {/* The chosen video and its notes */}
        <main className="lg:w-[58%]">
          {observation ? (
            <div className="rounded-xl bg-black/25 p-6 text-sm leading-6 text-stone-300">
              <div className="text-xs font-semibold uppercase tracking-wider text-amber-400">Clancy's observation · no video</div>
              <h2 className="mt-1 text-xl font-semibold text-stone-100">{observation.title}</h2>
              <h3 className="mt-4 text-xs font-semibold uppercase tracking-wider text-amber-400">Clancy says</h3>
              <p className="mt-1 text-stone-200">{observation.said}</p>
              <h3 className="mt-4 text-xs font-semibold uppercase tracking-wider text-amber-400">The game matches it with</h3>
              <p className="mt-1">{observation.game}</p>
              <p className="mt-3 text-stone-400">
                Switch it on or off under Habits on the{" "}
                <a href="/debug" className="font-semibold text-amber-300 hover:underline">
                  herd settings page
                </a>
                : "{observation.habit}".
              </p>
            </div>
          ) : !selected ? (
            <div className="rounded-xl bg-black/25 p-6 text-sm leading-6 text-stone-300">
              <h2 className="text-base font-semibold text-stone-100">Pick a video</h2>
              <p className="mt-2">
                Each of Clancy's training videos, with his point in a few lines, his own words (click a quote to jump to that
                moment), and how the game's cattle model uses it, or doesn't yet.
              </p>
            </div>
          ) : (
            <div>
              <video
                ref={player}
                key={selected.id}
                src={selected.url}
                poster={selected.thumb}
                controls
                playsInline
                className="aspect-video w-full rounded-xl bg-black"
              />
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-semibold text-stone-100">{selected.title}</h2>
                {cov && <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${cov.className}`}>{cov.label}</span>}
              </div>

              {note === null && <p className="mt-3 text-sm text-stone-400">Loading the notes…</p>}
              {note === "none" && (
                <p className="mt-3 text-sm text-stone-400">No notes for this video yet: it hasn't been transcribed and written up.</p>
              )}
              {note && note !== "none" && (
                <div className="mt-3 space-y-5 text-sm leading-6">
                  {note.summary && <p className="text-[15px] text-stone-200">{note.summary}</p>}

                  {game?.quotes && game.quotes.length > 0 && (
                    <section>
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-400">In Clancy's words</h3>
                      <ul className="mt-2 space-y-2">
                        {game.quotes.map((q, i) => (
                          <li key={i}>
                            <button
                              onClick={() => {
                                if (!player.current) return;
                                player.current.currentTime = seconds(q.t);
                                void player.current.play().catch(() => {});
                              }}
                              className="flex w-full gap-3 rounded-lg bg-black/25 px-3 py-2 text-left hover:bg-black/40"
                              title="Play from here"
                            >
                              <span className="shrink-0 font-mono text-xs leading-6 text-amber-300">▶ {q.t}</span>
                              <span className="italic text-stone-200">"{q.text}"</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {game?.videoShows && (
                    <section>
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-400">The video shows</h3>
                      {game.videoShows.summary && <p className="mt-1 text-stone-300">{game.videoShows.summary}</p>}
                      {game.videoShows.measured && game.videoShows.measured.length > 0 && (
                        <div className="mt-2 overflow-x-auto">
                          <table className="w-full text-left text-[13px]">
                            <thead className="text-stone-400">
                              <tr>
                                <th className="py-1 pr-3 font-semibold">Measured</th>
                                <th className="py-1 pr-3 font-semibold">In the video</th>
                                <th className="py-1 pr-3 font-semibold">In the game</th>
                                <th className="py-1 font-semibold"></th>
                              </tr>
                            </thead>
                            <tbody>
                              {game.videoShows.measured.map((m, i) => (
                                <tr key={i} className="border-t border-stone-800">
                                  <td className="py-1.5 pr-3 text-stone-200">{m.what}</td>
                                  <td className="py-1.5 pr-3 text-stone-300">{m.video}</td>
                                  <td className="py-1.5 pr-3 text-stone-300">{m.game}</td>
                                  <td className="py-1.5">
                                    <span
                                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                        m.verdict === "matches"
                                          ? "bg-emerald-600 text-white"
                                          : m.verdict === "close"
                                            ? "bg-emerald-800 text-emerald-100"
                                            : m.verdict === "differs"
                                              ? "bg-red-700 text-white"
                                              : "bg-stone-700 text-stone-300"
                                      }`}
                                    >
                                      {m.verdict}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </section>
                  )}

                  {game?.inGame && game.inGame.length > 0 && (
                    <section>
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-400">The game matches it with</h3>
                      <ul className="mt-2 space-y-3">
                        {game.inGame.map((g, i) => (
                          <li key={i} className="rounded-lg border border-stone-700 px-3 py-2">
                            <div className="font-semibold text-stone-100">{g.behaviour}</div>
                            <div className="text-stone-300">{g.how}</div>
                            {g.settings && g.settings.length > 0 && (
                              <div className="mt-1.5 flex flex-wrap gap-1">
                                {g.settings.map((s) => (
                                  <a
                                    key={s}
                                    href="/debug"
                                    title="Herd setting: tune it in Herd settings"
                                    className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[11px] text-stone-300 hover:bg-stone-700"
                                  >
                                    {s}
                                  </a>
                                ))}
                              </div>
                            )}
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {game?.gaps && (
                    <section>
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-400">Not in the game yet</h3>
                      <p className="mt-1 text-stone-300">{game.gaps}</p>
                    </section>
                  )}

                  {game?.tryIt && (
                    <section className="rounded-lg bg-amber-500/10 px-3 py-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-400">Try it</h3>
                      <p className="mt-1 text-stone-200">{game.tryIt}</p>
                      <a href="/" className="mt-2 inline-block font-semibold text-amber-300 hover:underline">
                        Open the game →
                      </a>
                    </section>
                  )}

                  {note.transcript && (
                    <details className="rounded-lg bg-black/20 px-3 py-2">
                      <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wider text-stone-400">
                        Full transcript
                      </summary>
                      <p className="mt-2 whitespace-pre-line text-stone-300">{note.transcript}</p>
                    </details>
                  )}
                </div>
              )}
            </div>
          )}
        </main>

        {/* The list, by topic */}
        <aside className="lg:w-[42%]">
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Search the videos…"
            className="w-full rounded-full bg-black/30 px-4 py-2 text-sm text-stone-100 placeholder:text-stone-500 focus:outline-none focus:ring-2 focus:ring-amber-500"
          />
          {error && (
            <div className="mt-4 rounded-lg bg-red-900/40 p-3 text-sm">
              Couldn't load the videos ({error}). The server may be waking up.{" "}
              <button onClick={() => setAttempt((a) => a + 1)} className="font-semibold text-amber-300 underline">
                Try again
              </button>
            </div>
          )}
          {!videos && !error && <p className="mt-4 text-sm text-stone-400">Loading the videos…</p>}
          <section className="mt-5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-amber-400">
              Clancy's observations <span className="text-stone-500">(no video)</span>
            </h2>
            <ul className="mt-2 space-y-1">
              {OBSERVATIONS.map((o) => (
                <li key={o.id}>
                  <button
                    onClick={() => {
                      setSelected(null);
                      setObs(o.id);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                    className={`w-full rounded-lg px-2 py-1.5 text-left text-sm text-stone-100 hover:bg-black/30 ${
                      obs === o.id ? "bg-black/40 ring-1 ring-amber-500" : ""
                    }`}
                  >
                    {o.title}
                  </button>
                </li>
              ))}
            </ul>
          </section>
          {grouped.map((g) => (
            <section key={g.topic} className="mt-5">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                {g.topic} <span className="text-stone-500">({g.items.length})</span>
              </h2>
              <ul className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                {g.items.map((v) => {
                  const n = notes.get(filePath(v.url));
                  const c = n?.coverage ? COVERAGE[n.coverage] : null;
                  return (
                    <li key={v.id}>
                      <button
                        onClick={() => choose(v)}
                        className={`flex w-full items-center gap-3 rounded-lg p-1.5 text-left hover:bg-black/30 ${
                          selected?.id === v.id ? "bg-black/40 ring-1 ring-amber-500" : ""
                        }`}
                      >
                        <img
                          src={v.thumb}
                          alt=""
                          loading="lazy"
                          className="h-12 w-20 shrink-0 rounded bg-black/40 object-cover"
                          onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")}
                        />
                        <span className="min-w-0">
                          <span className="line-clamp-2 text-sm text-stone-100">{v.title}</span>
                          {c ? (
                            <span className={`mt-0.5 inline-block rounded-full px-1.5 text-[10px] font-semibold ${c.className}`}>{c.label}</span>
                          ) : (
                            <span className="mt-0.5 inline-block text-[10px] text-stone-500">{n ? "Transcript only" : "No notes yet"}</span>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </aside>
      </div>
    </div>
  );
}
