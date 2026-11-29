import { describe, expect, it } from "vitest";
import { buildHtml, buildSubject, escapeHtml } from "../src/brevo.js";
import { flairAllowed, fromComment, fromPost, isRemoved, keywordRegex, Matcher, onePerThread } from "../src/filter.js";
import { loadConfig } from "../src/config.js";

describe("config/targets.json", () => {
  it("is valid", () => {
    expect(() => loadConfig()).not.toThrow();
  });
});
import { addSeen, advance, windowStart } from "../src/state.js";

const rules = {
  keywordGroups: {
    hrms: ["hrms", "payroll software", "zoho people", "keka"],
    webdev: ["need a web developer", "build an mvp"],
  },
  negativeKeywords: ["[for hire]", "for hire", "i am a developer", "my services"],
};
const m = new Matcher(rules);

const post = (over: Partial<Parameters<typeof fromPost>[0]> = {}) =>
  fromPost({
    id: "abc",
    created_utc: 1_700_000_000,
    subreddit: "startups",
    title: "Any good HRMS for a 40 person team?",
    selftext: "We use spreadsheets today.",
    permalink: "/r/startups/comments/abc/x/",
    author: "someone",
    link_flair_text: null,
    removed_by_category: null,
    ...over,
  });

const comment = (body: string, author = "someone") =>
  fromComment({ id: "c1", created_utc: 1_700_000_000, subreddit: "SaaS", body, permalink: "/r/SaaS/comments/abc/x/c1/", author, link_id: "t3_abc" });

describe("removed / deleted", () => {
  it("skips [removed] and [deleted] selftext", () => {
    expect(m.evaluate(post({ selftext: "[removed]" }))).toBeNull();
    expect(m.evaluate(post({ selftext: "[deleted]" }))).toBeNull();
  });
  it("skips posts with removed_by_category even if text is intact", () => {
    expect(isRemoved(post({ removed_by_category: "moderator" }))).toBe(true);
    expect(m.evaluate(post({ removed_by_category: "reddit" }))).toBeNull();
  });
  it("skips removed comments", () => {
    expect(m.evaluate(comment("[removed]"))).toBeNull();
  });
  it("skips AutoModerator", () => {
    expect(m.evaluate(comment("Looking at HRMS options?", "AutoModerator"))).toBeNull();
  });
});

describe("r/forhire flair rule", () => {
  const forhire = { flairPrefixes: ["Hiring"] };
  it("keeps Hiring and 'Hiring - Open'", () => {
    expect(flairAllowed("Hiring", forhire.flairPrefixes)).toBe(true);
    expect(flairAllowed("Hiring - Open", forhire.flairPrefixes)).toBe(true);
  });
  it("drops For Hire and missing flair", () => {
    expect(flairAllowed("For Hire", forhire.flairPrefixes)).toBe(false);
    expect(flairAllowed(null, forhire.flairPrefixes)).toBe(false);
    const p = post({ subreddit: "forhire", title: "Need a web developer for Shopify", link_flair_text: "For Hire" });
    expect(m.evaluate(p, forhire)).toBeNull();
  });
  it("matches a Hiring post with a keyword", () => {
    const p = post({ subreddit: "forhire", title: "[Hiring] Need a web developer", link_flair_text: "Hiring" });
    expect(m.evaluate(p, forhire)?.keyword).toBe("need a web developer");
  });
  it("drops a mis-flaired Hiring post whose title says For Hire", () => {
    const p = post({ title: "[For Hire] I build an MVP in 2 weeks", link_flair_text: "Hiring" });
    expect(m.evaluate(p, forhire)).toBeNull();
  });
});

describe("word boundaries & phrases", () => {
  it("is case-insensitive", () => {
    expect(m.findKeyword("we need an hrms")?.keyword).toBe("hrms");
    expect(m.findKeyword("Switching from KEKA")?.keyword).toBe("keka");
  });
  it("does not match inside other words", () => {
    expect(m.findKeyword("xhrms and hrmsy")).toBeNull();
    expect(m.findKeyword("kekamania")).toBeNull();
  });
  it("matches next to punctuation", () => {
    expect(m.findKeyword("(HRMS), payroll software!")?.keyword).toBe("hrms");
    expect(m.findKeyword("thoughts on zoho people?")?.keyword).toBe("zoho people");
  });
  it("matches phrases across extra whitespace/newlines but not partial phrases", () => {
    expect(m.findKeyword("we   need a\nweb developer asap")?.keyword).toBe("need a web developer");
    expect(m.findKeyword("we need a web")).toBeNull();
  });
  it("handles keywords with brackets", () => {
    expect(keywordRegex("[for hire]").test("[FOR HIRE] react dev")).toBe(true);
    expect(keywordRegex("[for hire]").test("for hire")).toBe(false);
  });
  it("matches post title + selftext, comment body", () => {
    expect(m.evaluate(post({ title: "Question", selftext: "is keka worth it?" }))?.group).toBe("hrms");
    expect(m.evaluate(comment("we had to build an MVP fast"))?.group).toBe("webdev");
  });
});

describe("negative keywords", () => {
  it("drops self-promotion", () => {
    expect(m.evaluate(post({ selftext: "I am a developer who built an HRMS, check my services" }))).toBeNull();
    expect(m.evaluate(comment("For hire: I build an MVP"))).toBeNull();
  });
  it("does not trigger on substrings", () => {
    expect(m.evaluate(comment("before hire date, which HRMS?"))?.keyword).toBe("hrms");
  });
});

describe("posts-only keywords", () => {
  const m2 = new Matcher({ ...rules, keywordGroups: { hrms: ["hris", "payroll software"] }, postsOnlyKeywords: ["hris"] });
  it("brand/topic words match posts but not comments", () => {
    expect(m2.evaluate(post({ title: "Which HRIS for 50 people?", selftext: "" }))?.keyword).toBe("hris");
    expect(m2.evaluate(comment("we put it in the HRIS"))).toBeNull();
  });
  it("intent phrases still match comments", () => {
    expect(m2.evaluate(comment("any payroll software you recommend?"))?.keyword).toBe("payroll software");
  });
});

describe("one match per thread", () => {
  const c = (id: string, link: string, t: number) =>
    m.evaluate(fromComment({ id, created_utc: t, subreddit: "x", body: "hrms?", permalink: `/c/${id}`, author: "a", link_id: link }))!;
  it("keeps the newest comment per thread, drops comments of a matched post", () => {
    const p = m.evaluate(post({ id: "p1" }))!; // thread t3_p1
    const out = onePerThread([c("a", "t3_x", 30), c("b", "t3_x", 20), c("d", "t3_p1", 10), p]);
    expect(out.map((x) => x.item.key)).toEqual(["t1_a", "t3_p1"]);
  });
});

describe("state helpers", () => {
  it("caps seen ids keeping newest, no duplicates", () => {
    expect(addSeen(["a", "b"], ["b", "c", "d"], 3)).toEqual(["b", "c", "d"]);
  });
  it("window start subtracts overlap; last_seen never goes backwards", () => {
    expect(windowStart(10_000, 30)).toBe(8_200);
    expect(advance(500, [100, 400])).toBe(500);
    expect(advance(500, [600, 550])).toBe(600);
    expect(advance(500, [])).toBe(500);
  });
});

describe("email", () => {
  it("escapes Reddit text and caps items", () => {
    expect(escapeHtml(`<script>"x"&'y'</script>`)).toBe("&lt;script&gt;&quot;x&quot;&amp;&#39;y&#39;&lt;/script&gt;");
    const many = Array.from({ length: 35 }, (_, i) => m.evaluate(post({ id: `p${i}`, title: `<b>HRMS</b> ${i}` }))!);
    const html = buildHtml(many, 30);
    expect(html).not.toContain("<b>HRMS</b>");
    expect(html).toContain("+5 more");
    expect(buildSubject(35)).toBe("[Lead Bot] 35 new matches");
    expect(buildSubject(1)).toBe("[Lead Bot] 1 new match");
  });
});
