import { fetchSince, type Kind, type RawComment, type RawPost } from "./arcticShift.js";
import { sendDigest } from "./brevo.js";
import { assertEmailEnv, loadConfig, loadEnv, type Config, type Env } from "./config.js";
import { fromComment, fromPost, Matcher, onePerThread, type Match } from "./filter.js";
import { addSeen, advance, loadState, saveState, stateKey, windowStart, type State } from "./state.js";

export interface RunResult {
  matches: Match[];
  sourcesTried: number;
  sourcesFailed: number;
}

/** One full run. Platform-agnostic: GitHub Actions just calls this via main(). */
export async function runOnce(config: Config, env: Env, now = Math.floor(Date.now() / 1000)): Promise<RunResult> {
  const loaded = loadState();
  const state: State = loaded ?? { last_seen: {}, seen_ids: [] };
  const matcher = new Matcher(config);

  const jobs = config.subreddits.flatMap((s) =>
    (["posts", "comments"] as Kind[]).filter((k) => s[k]).map((kind) => ({ sub: s, kind, key: stateKey(s.name, kind) })),
  );

  // First run ever: start from "now", email nothing (no backlog).
  if (!loaded && !env.dryRun) {
    for (const j of jobs) state.last_seen[j.key] = now;
    saveState(state);
    console.log(`First run: initialised last_seen=now for ${jobs.length} sources. No email sent.`);
    return { matches: [], sourcesTried: 0, sourcesFailed: 0 };
  }

  const seen = new Set(state.seen_ids);
  const newLastSeen: Record<string, number> = {};
  const allMatches: Match[] = [];
  let tried = 0;
  let failed = 0;

  for (const { sub, kind, key } of jobs) {
    let since = state.last_seen[key];
    if (env.dryRun) since = env.lookbackHours ? now - env.lookbackHours * 3600 : (since ?? now - 24 * 3600);
    if (since === undefined) {
      // Newly added subreddit: start from now, no backlog.
      newLastSeen[key] = now;
      console.log(`r/${sub.name} ${kind}: new source, starting from now`);
      continue;
    }
    tried++;
    try {
      const raw = await fetchSince(kind, sub.name, env.dryRun ? since : windowStart(since, config.overlapMinutes));
      const items = kind === "posts" ? (raw as RawPost[]).map(fromPost) : (raw as RawComment[]).map(fromComment);
      let hits = 0;
      for (const item of items) {
        if (seen.has(item.key) || (item.kind === "comment" && seen.has(item.threadKey))) continue; // already emailed (or its thread was)
        const m = matcher.evaluate(item, { flairPrefixes: sub.flairPrefixes });
        if (m) {
          seen.add(item.key);
          allMatches.push(m);
          hits++;
        }
      }
      newLastSeen[key] = advance(state.last_seen[key] ?? since, items.map((i) => i.createdUtc));
      console.log(`r/${sub.name} ${kind}: ${items.length} fetched, ${hits} matched`);
    } catch (err) {
      failed++;
      console.error(`r/${sub.name} ${kind}: FAILED - ${(err as Error).message}`);
    }
  }

  allMatches.sort((a, b) => b.item.createdUtc - a.item.createdUtc);
  // One email entry per thread (e.g. 5 comments in one r/humanresources thread -> 1).
  const matches = onePerThread(allMatches);

  if (tried > 0 && failed === tried) {
    throw new Error(`All ${tried} sources failed; not sending, not saving state.`);
  }

  if (env.dryRun) {
    console.log(`\nDRY RUN: ${matches.length} match(es). No email sent, state not saved.\n`);
    for (const m of matches) {
      const text = (m.item.title ?? m.item.body).replace(/\s+/g, " ").slice(0, 140);
      console.log(`[${m.group}/"${m.keyword}"] r/${m.item.subreddit} ${m.item.kind} u/${m.item.author}\n  ${text}\n  ${m.item.url}`);
    }
    return { matches, sourcesTried: tried, sourcesFailed: failed };
  }

  if (matches.length > 0) {
    // Throws on failure -> state not saved -> same matches retried next run.
    await sendDigest(matches, env, config.maxEmailItems);
  } else {
    console.log("No new matches. No email.");
  }

  Object.assign(state.last_seen, newLastSeen);
  // Mark every matched item AND every emailed thread as seen, so collapsed comments do not resurface next run.
  const seenNow = [...allMatches.map((m) => m.item.key), ...matches.map((m) => m.item.threadKey)];
  state.seen_ids = addSeen(state.seen_ids, seenNow, config.seenIdsCap);
  saveState(state);
  return { matches, sourcesTried: tried, sourcesFailed: failed };
}

async function main() {
  const env = loadEnv();
  const config = loadConfig();
  if (!env.dryRun) assertEmailEnv(env);
  const r = await runOnce(config, env);
  console.log(`Done: ${r.matches.length} match(es), ${r.sourcesFailed}/${r.sourcesTried} sources failed.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
