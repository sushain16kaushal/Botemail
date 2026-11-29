import { existsSync, readFileSync, writeFileSync } from "node:fs";

export interface State {
  /** "<subreddit>:<posts|comments>" -> newest created_utc seen (epoch seconds) */
  last_seen: Record<string, number>;
  /** Keys (t3_/t1_ ids) already emailed, newest last, capped. */
  seen_ids: string[];
}

export const stateKey = (subreddit: string, kind: "posts" | "comments") =>
  `${subreddit.toLowerCase()}:${kind}`;

export function loadState(path = "state.json"): State | null {
  if (!existsSync(path)) return null;
  const raw = JSON.parse(readFileSync(path, "utf8"));
  return {
    last_seen: raw.last_seen && typeof raw.last_seen === "object" ? raw.last_seen : {},
    seen_ids: Array.isArray(raw.seen_ids) ? raw.seen_ids : [],
  };
}

export function saveState(state: State, path = "state.json"): void {
  writeFileSync(path, JSON.stringify(state, null, 2) + "\n");
}

/** Append ids (deduped) and keep only the newest `cap`. */
export function addSeen(seen: string[], ids: string[], cap: number): string[] {
  const set = new Set(seen);
  const merged = [...seen];
  for (const id of ids) if (!set.has(id)) (set.add(id), merged.push(id));
  return merged.slice(-cap);
}

/** Fetch window start: last_seen minus overlap (delays/late indexing cause no misses; dedupe prevents repeats). */
export function windowStart(lastSeen: number, overlapMinutes: number): number {
  return lastSeen - overlapMinutes * 60;
}

/** last_seen never moves backwards. */
export function advance(prev: number, createdUtcs: number[]): number {
  return createdUtcs.length ? Math.max(prev, ...createdUtcs) : prev;
}
