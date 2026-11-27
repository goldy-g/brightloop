import { describe, expect, it } from "vitest";
import { classifySource, nameKey, TRUST_CAPS } from "../src/core/trust.ts";

const tier = (source: string, competitor: string) => classifySource(source, nameKey(competitor)).tier;

describe("source trust", () => {
  it("classifies the six sources of the sample", () => {
    expect(tier("lovable.dev/pricing", "Lovable")).toBe("official");
    expect(tier("sponsored post, ads.example", "Bolt")).toBe("paid_or_guest");
    expect(tier("x.com/@replit", "Replit")).toBe("community");
    expect(tier("techblog.example", "Replit")).toBe("third_party");
    expect(tier("launchpad.example, guest post", "Bolt")).toBe("paid_or_guest");
    expect(tier("reddit.com/r/vibecoding, u/anon", "v0")).toBe("anonymous");
  });

  it("knows a competitor's own site by its domain, for any competitor", () => {
    expect(tier("https://www.replit.com/blog/agent", "Replit")).toBe("official");
    expect(tier("blog.replit.com", "Replit")).toBe("official");
    expect(tier("bolt.new", "Bolt")).toBe("official");
    expect(tier("v0.app/pricing", "v0")).toBe("official");
    expect(tier("acme-builder.io", "Acme Builder")).toBe("official");
  });

  it("is not fooled by a competitor's name placed elsewhere in the address", () => {
    expect(tier("replit.com.news.example/launch", "Replit")).toBe("third_party");
    expect(tier("news.example/replit.com", "Replit")).toBe("third_party");
    expect(tier("replit-news.example", "Replit")).toBe("third_party");
    expect(tier("x.com/@replit_leaks", "Replit")).toBe("community");
    expect(tier("x.com/@someone/status/replit", "Replit")).toBe("community");
    expect(tier("reddit.com/r/replit", "Replit")).toBe("community");
    expect(tier("linkedin.com/in/replit", "Replit")).toBe("community");
  });

  it("puts a paid, guest or anonymous marker below everything else, even on an official site", () => {
    expect(tier("replit.com/blog, guest post", "Replit")).toBe("paid_or_guest");
    expect(tier("Sponsored: x.com/@replit", "Replit")).toBe("paid_or_guest");
    expect(tier("x.com, anonymous tip", "Replit")).toBe("anonymous");
    expect(tier("rumour on a forum", "Replit")).toBe("anonymous");
  });

  it("gives low trust to a source it cannot place", () => {
    expect(tier("a friend told me", "Replit")).toBe("unknown");
    expect(tier("???", "Replit")).toBe("unknown");
  });

  it("orders the caps so that weak sources stay weak", () => {
    expect(TRUST_CAPS.official).toBeGreaterThan(TRUST_CAPS.third_party);
    expect(TRUST_CAPS.third_party).toBeGreaterThan(TRUST_CAPS.community);
    expect(TRUST_CAPS.community).toBeGreaterThan(TRUST_CAPS.paid_or_guest);
    expect(TRUST_CAPS.paid_or_guest).toBeGreaterThan(TRUST_CAPS.anonymous);
    for (const cap of Object.values(TRUST_CAPS)) {
      expect(cap).toBeGreaterThan(0);
      expect(cap).toBeLessThan(1);
    }
  });
});
