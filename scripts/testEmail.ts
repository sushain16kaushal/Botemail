/** Sends one sample digest email via Brevo to check delivery. Needs BREVO_API_KEY, SENDER_EMAIL, RECIPIENT_EMAILS. */
import { sendDigest } from "../src/brevo.js";
import { assertEmailEnv, loadEnv } from "../src/config.js";
import { fromPost } from "../src/filter.js";

const env = loadEnv();
assertEmailEnv(env);
const item = fromPost({
  id: "test",
  created_utc: Math.floor(Date.now() / 1000),
  subreddit: "test",
  title: "TEST: Looking for an HRMS <not a real lead>",
  selftext: "This is a test email from Lead Bot. If you can read this, Brevo works.",
  permalink: "/r/test/",
  author: "lead-bot",
});
await sendDigest([{ item, group: "hrms", keyword: "hrms" }], env, 30);
