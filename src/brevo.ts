import type { Env } from "./config.js";
import type { Match } from "./filter.js";

const BREVO_URL = "https://api.brevo.com/v3/smtp/email";
const SNIPPET_MAX = 300;

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function snippet(m: Match): string {
  const raw = m.item.title ? `${m.item.title} — ${m.item.body}` : m.item.body;
  const flat = raw.replace(/\s+/g, " ").trim();
  return flat.length > SNIPPET_MAX ? flat.slice(0, SNIPPET_MAX - 1) + "…" : flat;
}

const fmtTime = (epoch: number) =>
  new Date(epoch * 1000).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  }) + " IST";

export function buildSubject(total: number): string {
  return `[Lead Bot] ${total} new match${total === 1 ? "" : "es"}`;
}

export function buildHtml(matches: Match[], maxItems: number): string {
  const shown = matches.slice(0, maxItems);
  const extra = matches.length - shown.length;
  const bySub = new Map<string, Match[]>();
  for (const m of shown) {
    const k = m.item.subreddit;
    bySub.set(k, [...(bySub.get(k) ?? []), m]);
  }
  const sections = [...bySub.entries()]
    .map(([sub, ms]) => {
      const rows = ms
        .map((m) => {
          const url = escapeHtml(m.item.url);
          return `<li style="margin:0 0 14px">
  <div style="font-size:12px;color:#666">${m.item.kind} · <b>${escapeHtml(m.group)}</b> · matched “${escapeHtml(m.keyword)}” · u/${escapeHtml(m.item.author)} · ${escapeHtml(fmtTime(m.item.createdUtc))}</div>
  <div style="margin:2px 0">${escapeHtml(snippet(m))}</div>
  <a href="${url}">${url}</a>
</li>`;
        })
        .join("\n");
      return `<h3 style="margin:18px 0 8px">r/${escapeHtml(sub)} (${ms.length})</h3>\n<ul style="padding-left:18px;margin:0">${rows}</ul>`;
    })
    .join("\n");
  const more = extra > 0 ? `<p><b>+${extra} more</b> not shown.</p>` : "";
  return `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.4">
<p>${matches.length} new Reddit match${matches.length === 1 ? "" : "es"}:</p>
${sections}
${more}
<p style="font-size:12px;color:#888">Sent by Lead Bot (read-only, finds &amp; notifies only).</p>
</div>`;
}

export async function sendDigest(matches: Match[], env: Env, maxItems: number): Promise<void> {
  const res = await fetch(BREVO_URL, {
    method: "POST",
    signal: AbortSignal.timeout(20_000),
    headers: {
      "api-key": env.brevoApiKey,
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify({
      sender: { email: env.senderEmail, name: env.senderName },
      to: env.recipients.map((email) => ({ email })),
      subject: buildSubject(matches.length),
      htmlContent: buildHtml(matches, maxItems),
    }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Brevo HTTP ${res.status}: ${text.slice(0, 300)}`);
  console.log(`Email sent to ${env.recipients.length} recipient(s): ${text.slice(0, 120)}`);
}
