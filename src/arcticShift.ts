/**
 * The ONLY module that talks to the data source (Arctic Shift public API).
 * Read-only. Swap this file to change the source.
 */

const BASE = "https://arctic-shift.photon-reddit.com/api";
const TIMEOUT_MS = 15_000;
const MAX_TRIES = 3;
/** Arctic Shift answers "Timeout. Maybe slow down a bit" when hit too fast. */
const MIN_GAP_MS = 1_200;

export interface RawPost {
  id: string;
  created_utc: number;
  subreddit: string;
  title: string;
  selftext?: string | null;
  permalink: string;
  author: string;
  link_flair_text?: string | null;
  removed_by_category?: string | null;
}

export interface RawComment {
  id: string;
  created_utc: number;
  subreddit: string;
  body?: string | null;
  permalink: string;
  author: string;
  link_id: string;
}

export type Kind = "posts" | "comments";

class RetryableError extends Error {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let lastCallAt = 0;

async function politeGap(): Promise<void> {
  const wait = lastCallAt + MIN_GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastCallAt = Date.now();
}

async function getOnce(url: string): Promise<unknown[]> {
  await politeGap();
  let res: Response;
  try {
    res = await fetch(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: "application/json", "user-agent": "reddit-lead-bot (read-only)" },
    });
  } catch (err) {
    throw new RetryableError(`network/timeout: ${(err as Error).message}`);
  }
  if (res.status === 429 || res.status >= 500) throw new RetryableError(`HTTP ${res.status}`);
  const text = await res.text();
  let json: { data?: unknown[] | null; error?: string | null };
  try {
    json = JSON.parse(text);
  } catch {
    throw new RetryableError(`HTTP ${res.status}, non-JSON body: ${text.slice(0, 120)}`);
  }
  if (json.error) {
    if (/timeout|slow down|rate/i.test(json.error)) throw new RetryableError(json.error);
    throw new Error(`Arctic Shift error: ${json.error}`);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
  return json.data ?? [];
}

async function getJson(path: string, params: Record<string, string | number>): Promise<unknown[]> {
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  const url = `${BASE}${path}?${qs}`;
  for (let attempt = 1; ; attempt++) {
    try {
      return await getOnce(url);
    } catch (err) {
      if (!(err instanceof RetryableError) || attempt >= MAX_TRIES) throw err;
      const backoff = 2_000 * 2 ** (attempt - 1);
      console.warn(`  retry ${attempt}/${MAX_TRIES - 1} in ${backoff}ms (${err.message})`);
      await sleep(backoff);
    }
  }
}

/**
 * Newest items in `subreddit` created after `afterEpoch` (seconds), newest first.
 * Pages backwards (via `before`) if a page is full, up to `maxPages`.
 */
export async function fetchSince<K extends Kind>(
  kind: K,
  subreddit: string,
  afterEpoch: number,
  maxPages = 5,
): Promise<K extends "posts" ? RawPost[] : RawComment[]> {
  const out: Array<RawPost | RawComment> = [];
  let before: number | undefined;
  for (let page = 0; page < maxPages; page++) {
    const params: Record<string, string | number> = {
      subreddit,
      sort: "desc",
      limit: 100,
      after: Math.floor(afterEpoch),
    };
    if (before !== undefined) params.before = before;
    const batch = (await getJson(`/${kind}/search`, params)) as Array<RawPost | RawComment>;
    out.push(...batch);
    if (batch.length < 100) break;
    const oldest = Math.min(...batch.map((x) => x.created_utc));
    if (before !== undefined && oldest >= before) break; // no progress guard
    before = oldest;
  }
  return out as K extends "posts" ? RawPost[] : RawComment[];
}

export const fetchPosts = (sub: string, after: number) => fetchSince("posts", sub, after);
export const fetchComments = (sub: string, after: number) => fetchSince("comments", sub, after);
