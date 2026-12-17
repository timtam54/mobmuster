/**
 * Who's riding: Clancy, Johno, Pete or Tim. Each person's settings (herd tuning, muster setup,
 * coach and VR choices) are saved on the server (the MusterUser table) so they follow them from
 * computer to phone to headset. In this browser they live in localStorage as before; this copies
 * them in when a person is picked, and saves them back whenever they change, from any page.
 */
const API = "https://jobsafeproapi.azurewebsites.net/api/musteruser";
const USER_KEY = "muster-user";
const SKIP_KEY = "muster-user-skip";
/** The people to pick from when the server can't be reached (the server's list is used when it can). */
export const PEOPLE = ["Clancy", "Johno", "Pete", "Tim"];
/** The settings that follow a person (localStorage keys). */
const SYNCED = ["muster-tuning", "muster-setup", "muster-coach-mode", "muster-vr-control", "muster-vr-panel", "muster-progress"];

export function currentUser(): string | null {
  try {
    return localStorage.getItem(USER_KEY);
  } catch {
    return null;
  }
}

/** The people to pick from; empty if the server can't be reached. */
export async function listUsers(): Promise<string[]> {
  try {
    const r = await fetch(API);
    if (!r.ok) return [];
    return ((await r.json()) as { name: string }[]).map((u) => u.name);
  } catch {
    return [];
  }
}

function snapshot(): string {
  const out: Record<string, string> = {};
  try {
    for (const k of SYNCED) {
      const v = localStorage.getItem(k);
      if (v !== null) out[k] = v;
    }
  } catch {
    // Storage blocked: nothing to save.
  }
  return JSON.stringify(out);
}

async function save(name: string, settings: string, keepalive = false): Promise<boolean> {
  try {
    const r = await fetch(`${API}/${encodeURIComponent(name)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ settings }),
      keepalive,
    });
    return r.ok;
  } catch {
    return false;
  }
}

/**
 * Pick a person: their saved settings replace this browser's (a first-time person keeps this
 * browser's settings as their starting point), then the page reloads to use them.
 */
export async function chooseUser(name: string): Promise<void> {
  try {
    // Remembered on this device even if the server can't be reached; settings sync once it can.
    localStorage.setItem(USER_KEY, name);
  } catch {
    // Storage blocked: nothing will be remembered.
  }
  try {
    const r = await fetch(`${API}/${encodeURIComponent(name)}`);
    const u = r.ok ? ((await r.json()) as { settings?: string | null }) : null;
    if (u?.settings) {
      const saved = JSON.parse(u.settings) as Record<string, string>;
      for (const k of SYNCED) {
        if (k in saved) localStorage.setItem(k, saved[k]);
        else localStorage.removeItem(k);
      }
    } else if (r.ok) {
      await save(name, snapshot());
    }
  } catch {
    // Server or storage unavailable: carry on with this browser's settings.
  }
  window.location.reload();
}

/** "Skip" on the picker: don't ask again until the browser is next opened. */
export function pickerSkipped(): boolean {
  try {
    return sessionStorage.getItem(SKIP_KEY) === "1";
  } catch {
    return false;
  }
}

export function skipPicker(): void {
  try {
    sessionStorage.setItem(SKIP_KEY, "1");
  } catch {
    // Asked again next page; fine.
  }
}

/** Stop using a person's saved settings on this browser (back to the picker). */
export function forgetUser(): void {
  try {
    localStorage.removeItem(USER_KEY);
    sessionStorage.removeItem(SKIP_KEY);
  } catch {
    // Nothing to forget.
  }
  window.location.reload();
}

let started = false;

/** Save the current person's settings whenever they change (checked every few seconds, and on leaving). */
export function startProfileSync(): void {
  if (started) return;
  started = true;
  let last = snapshot();
  const flush = (keepalive = false) => {
    const name = currentUser();
    const now = snapshot();
    if (!name || now === last) return;
    last = now;
    // Didn't reach the server: try again next time round.
    void save(name, now, keepalive).then((ok) => {
      if (!ok) last = "";
    });
  };
  window.setInterval(() => flush(), 3000);
  window.addEventListener("pagehide", () => flush(true));
}
