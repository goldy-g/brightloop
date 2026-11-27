// How far a claim can be trusted, read from where it was published. The caps are judgment
// calls, not measurements.

import type { Trust, TrustTier } from "./types.ts";

export const TRUST_CAPS: Record<TrustTier, number> = {
  official: 0.9, // the competitor's own site
  ad_library: 0.8, // an ad seen in a platform's ad library
  third_party: 0.55, // someone else's site
  community: 0.35, // a forum or social post
  unknown: 0.3, // no recognizable origin
  paid_or_guest: 0.2, // sponsored or guest content
  anonymous: 0.15, // an anonymous or unnamed author
};

/** A source that hid text or addressed an AI loses the benefit of the doubt. */
export const TAMPERED_CAP = 0.2;

const PAID_OR_GUEST = /\b(?:sponsor(?:ed|ship)?|advertorial|paid|promoted|promotion|guest)\b/i;
const ANONYMOUS = /\b(?:anon|anonymous|unnamed|unverified|rumou?rs?|leak(?:ed|s)?)\b|\bu\/anon/i;

const COMMUNITY_HOSTS = new Set([
  "x.com",
  "twitter.com",
  "reddit.com",
  "linkedin.com",
  "facebook.com",
  "instagram.com",
  "threads.net",
  "bsky.app",
  "youtube.com",
  "tiktok.com",
  "medium.com",
  "substack.com",
  "producthunt.com",
  "github.com",
  "discord.com",
  "ycombinator.com",
]);

const HOST = /(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*)/i;

/** Lower-case letters and digits only, so "Claude Code" and "claude-code" compare equal. */
export function nameKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function trustOf(tier: TrustTier): Trust {
  return { tier, cap: TRUST_CAPS[tier] };
}

/** Classifies the `source` of a pricing or launch signal. */
export function classifySource(source: string, competitorKey: string): Trust {
  if (PAID_OR_GUEST.test(source)) return trustOf("paid_or_guest");
  if (ANONYMOUS.test(source)) return trustOf("anonymous");

  const host = HOST.exec(source)?.[1];
  if (!host) return trustOf("unknown");
  // The last two labels. A name under a two-part suffix such as "co.uk" will not match a
  // competitor, which errs towards lower trust. That is the safe direction.
  const site = host
    .toLowerCase()
    .replace(/^www\./, "")
    .split(".")
    .slice(-2)
    .join(".");
  if (COMMUNITY_HOSTS.has(site)) return trustOf("community");
  const label = site.split(".")[0] ?? "";
  return trustOf(competitorKey.length > 0 && nameKey(label) === competitorKey ? "official" : "third_party");
}
