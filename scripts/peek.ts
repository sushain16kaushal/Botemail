/** Manual sanity check: print the latest 5 posts and comments of a subreddit. Usage: npm run peek -- startups */
import { fetchSince } from "../src/arcticShift.js";

const sub = process.argv[2] ?? "startups";
const now = Math.floor(Date.now() / 1000);
const age = (t: number) => `${Math.round((now - t) / 60)}m ago`;

const posts = (await fetchSince("posts", sub, now - 7 * 86400, 1)).slice(0, 5);
console.log(`\n== r/${sub} latest posts ==`);
for (const p of posts)
  console.log(`${age(p.created_utc).padEnd(9)} [${p.link_flair_text ?? "-"}]${p.removed_by_category ? " (removed)" : ""} ${p.title.slice(0, 90)}`);

const comments = (await fetchSince("comments", sub, now - 86400, 1)).slice(0, 5);
console.log(`\n== r/${sub} latest comments ==`);
for (const c of comments) console.log(`${age(c.created_utc).padEnd(9)} ${(c.body ?? "").replace(/\s+/g, " ").slice(0, 90)}`);
