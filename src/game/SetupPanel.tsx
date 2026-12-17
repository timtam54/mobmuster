import { useState } from "react";
import { SCENARIOS, scenarioFor } from "./scenarios";
import { MOB_SIZE_MAX, MOB_SIZE_MIN, type MusterSetup } from "./setup";

const TIMBER_LABEL = { none: "no timber", scattered: "scattered timber", heavy: "heavy timber" } as const;
const ROCKS_LABEL = { none: "", scattered: " · rocks", lots: " · lots of rocks" } as const;

/** One line on the start screen summing up the muster; opens to change it. */
export function SetupPanel({ setup, onChange }: { setup: MusterSetup; onChange: (s: MusterSetup) => void }) {
  const [open, setOpen] = useState(false);
  // The slider moves freely; the muster is only rebuilt when it's let go.
  const [mob, setMob] = useState(setup.mobSize);
  const yardWork = setup.exercise === "yards";
  const scenario = scenarioFor(setup.exercise);
  const summary = scenario
    ? `${scenario.label} · ${setup.mobSize} head`
    : yardWork
      ? `Yard work · ${setup.mobSize} head · two yards`
      : `${setup.mobSize} head · ${TIMBER_LABEL[setup.timber]}${ROCKS_LABEL[setup.rocks]} · ${setup.yards === 2 ? "two yards" : "one yard"}`;

  return (
    <div className="mt-4 rounded-xl bg-black/25 text-left text-sm">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-2 text-stone-300 hover:text-stone-100"
      >
        <span className="text-xs font-semibold uppercase tracking-wider text-amber-400">Muster setup</span>
        <span className="truncate">{summary}</span>
        <span className="ml-auto text-xs" aria-hidden>
          {open ? "▲" : "▼"}
        </span>
      </button>
      {open && (
        <div className="space-y-3 px-3 pb-3">
          <Row label="Exercise">
            <Choice
              value={setup.exercise}
              options={[
                ["paddock", "Paddock muster", "Gather the mob in the paddock and walk them into the yards"],
                ["yards", "Yard work", "Start in the holding yard with the cattle and put them through into the next yard, like a feedlot"],
              ]}
              onPick={(v) => onChange({ ...setup, exercise: v })}
            />
          </Row>
          <Row label="Or practise one skill">
            <div className="grid grid-cols-2 gap-1" role="radiogroup">
              {SCENARIOS.map((sc) => (
                <button
                  key={sc.id}
                  role="radio"
                  aria-checked={setup.exercise === sc.id}
                  title={sc.hint}
                  onClick={() => setup.exercise !== sc.id && onChange({ ...setup, exercise: sc.id })}
                  className={`rounded-full px-2 py-1 text-xs font-semibold ${
                    setup.exercise === sc.id ? "bg-amber-500 text-black" : "bg-stone-700 text-stone-200 hover:bg-stone-600"
                  }`}
                >
                  {sc.label}
                </button>
              ))}
            </div>
            {scenario && <p className="mt-1 text-xs text-stone-400">{scenario.hint}</p>}
          </Row>
          <Row label={`Mob size: ${mob} head`}>
            <input
              type="range"
              min={MOB_SIZE_MIN}
              max={MOB_SIZE_MAX}
              step={10}
              value={mob}
              onChange={(e) => setMob(Number(e.target.value))}
              onPointerUp={() => mob !== setup.mobSize && onChange({ ...setup, mobSize: mob })}
              onKeyUp={() => mob !== setup.mobSize && onChange({ ...setup, mobSize: mob })}
              className="w-full accent-amber-500"
              aria-label="Mob size"
            />
            <div className="flex justify-between text-[11px] text-stone-500">
              <span>{MOB_SIZE_MIN}: easier</span>
              <span>{MOB_SIZE_MAX}: harder</span>
            </div>
          </Row>
          <Row label="Time of day">
            <Choice
              value={setup.timeOfDay ?? "midday"}
              options={[
                ["midday", "Midday", "High sun"],
                ["morning", "Morning", "Low warm sun and long shadows"],
              ]}
              onPick={(v) => onChange({ ...setup, timeOfDay: v })}
            />
          </Row>
          {!yardWork && !scenario && (
            <>
              <Row label="Timber">
                <Choice
                  value={setup.timber}
                  options={[
                    ["none", "None", "Open paddock"],
                    ["scattered", "Scattered", "A few clumps of trees: cattle split round them and lose sight of you"],
                    ["heavy", "Heavy", "Patches of timber all through the paddock"],
                  ]}
                  onPick={(v) => onChange({ ...setup, timber: v })}
                />
              </Row>
              <Row label="Rocks">
                <Choice
                  value={setup.rocks}
                  options={[
                    ["none", "None", "No boulders"],
                    ["scattered", "Scattered", "A few boulders: ride into one (or a tree) at speed and you crash"],
                    ["lots", "Lots", "Rocky country: watch where you're going"],
                  ]}
                  onPick={(v) => onChange({ ...setup, rocks: v })}
                />
              </Row>
              <Row label="Yards">
                <Choice
                  value={setup.yards}
                  options={[
                    [1, "One", "The paddock gate opens straight into the yard"],
                    [2, "Two", "A holding yard first, then a narrow gate into the final yard: they can bank up at it"],
                  ]}
                  onPick={(v) => onChange({ ...setup, yards: v })}
                />
              </Row>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1 text-xs text-stone-400">{label}</div>
      {children}
    </div>
  );
}

function Choice<T extends string | number>({
  value,
  options,
  onPick,
}: {
  value: T;
  options: [T, string, string][];
  onPick: (v: T) => void;
}) {
  return (
    <div className="flex gap-1" role="radiogroup">
      {options.map(([v, label, hint]) => (
        <button
          key={String(v)}
          role="radio"
          aria-checked={value === v}
          title={hint}
          onClick={() => value !== v && onPick(v)}
          className={`flex-1 rounded-full px-2 py-1 text-xs font-semibold ${
            value === v ? "bg-amber-500 text-black" : "bg-stone-700 text-stone-200 hover:bg-stone-600"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
