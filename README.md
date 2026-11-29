# Reddit Lead Finder Bot

Finds Reddit posts and comments about HRMS / payroll / attendance software and web-development hiring, and emails one digest of links. The bot is **read-only**: it never logs in, posts, comments, votes or DMs. A human handles all replies.

- **Data source:** [Arctic Shift](https://arctic-shift.photon-reddit.com) public API (free, no key). All fetch code is in `src/arcticShift.ts`.
- **Email:** Brevo transactional API (free plan).
- **Scheduler:** GitHub Actions, every 15 min. State is kept in `state.json` on a separate `state` branch.

## How a run works
1. Fetch the newest posts and comments per subreddit since the last run, plus a 30-min overlap so delayed runs miss nothing.
2. Drop removed/deleted items, AutoModerator, and self-promotion (negative keywords). On r/forhire, keep only posts with a `Hiring…` flair.
3. Match the keywords (case-insensitive, whole words/phrases) and skip anything already emailed.
4. Keep one entry per thread (several matching comments in one thread become one entry). If there is at least one match, send ONE email (max 30 items, then "+X more"). If there are none, send nothing.
5. Save the state.

The first run ever only records "now" and sends nothing, so you don't get an old backlog. A subreddit added later also starts from "now".

## Setup
1. **Brevo:** verify a sender email (Senders, Domains & IPs). Create an **API key** (`xkeysib-…`, *not* an SMTP key) with Restricted access → Transactional email: **All**. Keep "Authorized IPs" off, because GitHub runner IPs change.
2. **GitHub secrets** (Settings → Secrets and variables → Actions): `BREVO_API_KEY`, `SENDER_EMAIL`, `RECIPIENT_EMAILS` (comma-separated).
3. **Settings → Actions → General → Workflow permissions:** "Read and write".
4. Push to `main`. In the **Actions** tab → *Lead Bot poll* → **Run workflow**:
   - first with `test_email` ✔: checks that the email arrives (look in spam and mark it "Not spam")
   - then with `dry_run` ✔: shows the matches in the logs
   - then a normal run: initialises the state. After that, the cron runs every 15 min.

## Editing targets
Everything is in `config/targets.json`:
- `keywordGroups`: add or remove keywords per group (new groups are fine too).
- `postsOnlyKeywords`: topic or brand words (e.g. `hris`, `gusto`, `web designer`) that count only in **posts**. In comments they are mostly chatter. Each must also be listed in a group.
- `negativeKeywords`: anything matching these is dropped.
- `subreddits`: `{ "name", "posts", "comments", "flairPrefixes"? }`.

Commit the change and the next run picks it up.

## Local use
```bash
npm ci
npm test                                  # filter unit tests
npm run peek -- startups                  # latest 5 posts/comments (freshness check)
LOOKBACK_HOURS=24 npm run dry             # dry run over the last 24h (no email, no state)
cp .env.example .env && npm run test-email  # needs real Brevo values in .env (never commit .env)
```

## Known caveats
- Arctic Shift is a volunteer project with no SLA, and it rate-limits ("slow down"). The bot spaces its requests about 1.2 s apart and retries 3 times. If one subreddit fails, the others still run. If **all** sources fail, the workflow fails and GitHub emails you.
- GitHub may start scheduled runs several minutes late. The overlap window and the id dedupe cover this.
- GitHub can disable cron on repos with no activity for 60 days. If that happens, re-enable it in the Actions tab.
- A Gmail sender (instead of a company domain) makes spam-folder delivery more likely.
