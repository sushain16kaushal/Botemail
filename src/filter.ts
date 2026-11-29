/** Pure filtering logic. No I/O. */
import type { RawComment, RawPost } from "./arcticShift.js";

export interface Item {
  kind: "post" | "comment";
  /** Reddit fullname-style id (t3_xxx for posts, t1_xxx for comments): used for dedupe. */
  key: string;
  id: string;
  subreddit: string;
  author: string;
  createdUtc: number;
  url: string;
  title: string | null;
  /** selftext for posts, body for comments */
  body: string;
  flair: string | null;
  removedByCategory: string | null;
}

export interface Match {
  item: Item;
  group: string;
  keyword: string;
}

export interface FilterRules {
  keywordGroups: Record<string, string[]>;
  negativeKeywords: string[];
}

export function fromPost(p: RawPost): Item {
  return {
    kind: "post",
    key: `t3_${p.id}`,
    id: p.id,
    subreddit: p.subreddit,
    author: p.author,
    createdUtc: p.created_utc,
    url: `https://www.reddit.com${p.permalink}`,
    title: p.title ?? "",
    body: p.selftext ?? "",
    flair: p.link_flair_text ?? null,
    removedByCategory: p.removed_by_category ?? null,
  };
}

export function fromComment(c: RawComment): Item {
  return {
    kind: "comment",
    key: `t1_${c.id}`,
    id: c.id,
    subreddit: c.subreddit,
    author: c.author,
    createdUtc: c.created_utc,
    url: `https://www.reddit.com${c.permalink}`,
    title: null,
    body: c.body ?? "",
    flair: null,
    removedByCategory: null,
  };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Case-insensitive, word-boundary match. A phrase matches as a phrase
 * (any whitespace between words). Boundaries are Unicode-aware, so
 * "hrms" does not match inside "xhrmsy", and "[for hire]" works even
 * though it starts/ends with punctuation.
 */
export function keywordRegex(keyword: string): RegExp {
  const body = keyword.trim().split(/\s+/).map(escapeRe).join("\\s+");
  return new RegExp(`(?<![\\p{L}\\p{N}_])${body}(?![\\p{L}\\p{N}_])`, "iu");
}

const REMOVED = new Set(["[removed]", "[deleted]"]);

export function isRemoved(item: Item): boolean {
  if (item.removedByCategory) return true;
  return REMOVED.has(item.body.trim());
}

export function flairAllowed(flair: string | null, prefixes?: string[]): boolean {
  if (!prefixes || prefixes.length === 0) return true;
  const f = (flair ?? "").trim().toLowerCase();
  return prefixes.some((p) => f.startsWith(p.toLowerCase()));
}

export function searchableText(item: Item): string {
  return item.title ? `${item.title}\n${item.body}` : item.body;
}

export class Matcher {
  private groups: Array<{ group: string; keyword: string; re: RegExp }>;
  private negatives: RegExp[];

  constructor(rules: FilterRules) {
    this.groups = Object.entries(rules.keywordGroups).flatMap(([group, kws]) =>
      kws.map((keyword) => ({ group, keyword, re: keywordRegex(keyword) })),
    );
    this.negatives = rules.negativeKeywords.map(keywordRegex);
  }

  /** First matching keyword (config order), or null. */
  findKeyword(text: string): { group: string; keyword: string } | null {
    for (const g of this.groups) if (g.re.test(text)) return { group: g.group, keyword: g.keyword };
    return null;
  }

  hasNegative(text: string): boolean {
    return this.negatives.some((re) => re.test(text));
  }

  /** Returns a Match if the item should be emailed, otherwise null. */
  evaluate(item: Item, opts: { flairPrefixes?: string[] } = {}): Match | null {
    if (isRemoved(item)) return null;
    if (item.author === "AutoModerator") return null;
    if (item.kind === "post" && !flairAllowed(item.flair, opts.flairPrefixes)) return null;
    const text = searchableText(item);
    if (this.hasNegative(text)) return null;
    const hit = this.findKeyword(text);
    return hit ? { item, ...hit } : null;
  }
}
