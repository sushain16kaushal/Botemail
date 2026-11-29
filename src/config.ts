import { readFileSync } from "node:fs";
import { z } from "zod";

const SubredditSchema = z.object({
  name: z.string().min(1),
  posts: z.boolean().default(true),
  comments: z.boolean().default(true),
  /** If set, only keep posts whose flair starts with one of these (case-insensitive). */
  flairPrefixes: z.array(z.string().min(1)).optional(),
});

const ConfigSchema = z.object({
  overlapMinutes: z.number().int().min(0).default(30),
  maxEmailItems: z.number().int().min(1).default(30),
  seenIdsCap: z.number().int().min(100).default(2000),
  keywordGroups: z
    .record(z.string(), z.array(z.string().min(1)).min(1))
    .refine((g) => Object.keys(g).length > 0, "need at least one keyword group"),
  /** Keywords (also listed in a group) that only count in posts, not comments. */
  postsOnlyKeywords: z.array(z.string().min(1)).default([]),
  negativeKeywords: z.array(z.string().min(1)).default([]),
  subreddits: z.array(SubredditSchema).min(1),
}).superRefine((c, ctx) => {
  const all = new Set(Object.values(c.keywordGroups).flat().map((k) => k.toLowerCase()));
  const unknown = c.postsOnlyKeywords.filter((k) => !all.has(k.toLowerCase()));
  if (unknown.length)
    ctx.addIssue({ code: "custom", path: ["postsOnlyKeywords"], message: `not in any keyword group: ${unknown.join(", ")}` });
});

export type Config = z.infer<typeof ConfigSchema>;
export type SubredditConfig = z.infer<typeof SubredditSchema>;

export function loadConfig(path = "config/targets.json"): Config {
  const raw = JSON.parse(readFileSync(path, "utf8"));
  const parsed = ConfigSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Invalid ${path}:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}

export interface Env {
  dryRun: boolean;
  lookbackHours: number | null;
  brevoApiKey: string;
  senderEmail: string;
  senderName: string;
  recipients: string[];
}

export function loadEnv(argv = process.argv): Env {
  try {
    process.loadEnvFile(".env");
  } catch {
    /* no .env file: fine (CI uses real env vars) */
  }
  const e = process.env;
  const dryRun = argv.includes("--dry-run") || e.DRY_RUN?.trim().toLowerCase() === "true";
  const lookback = Number(e.LOOKBACK_HOURS);
  return {
    dryRun,
    lookbackHours: Number.isFinite(lookback) && lookback > 0 ? lookback : null,
    brevoApiKey: e.BREVO_API_KEY?.trim() ?? "",
    senderEmail: e.SENDER_EMAIL?.trim() ?? "",
    senderName: e.SENDER_NAME?.trim() || "Lead Bot",
    recipients: (e.RECIPIENT_EMAILS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  };
}

/** Throws if email settings are missing (only needed when not in dry-run). */
export function assertEmailEnv(env: Env): void {
  const missing = [
    !env.brevoApiKey && "BREVO_API_KEY",
    !env.senderEmail && "SENDER_EMAIL",
    env.recipients.length === 0 && "RECIPIENT_EMAILS",
  ].filter(Boolean);
  if (missing.length) throw new Error(`Missing env vars: ${missing.join(", ")}`);
}
