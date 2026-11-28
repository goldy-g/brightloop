// What is collected, and from where. This list is ours.

export interface Competitor {
  /** The name used in signals and items. */
  name: string;
  /** Landing domains to ask the source about: where the competitor's ads point to. */
  domains: string[];
  /**
   * The competitor's own company, as the source names the advertiser. An ad that points to the
   * competitor's domain but was placed by anyone else is skipped. If a competitor renames its
   * company, its ads are skipped, visibly, until the new name is added here. With no list,
   * no ad is skipped for this reason.
   */
  advertisers?: string[];
}

export const COMPETITORS: Competitor[] = [
  { name: "Lovable", domains: ["lovable.dev"], advertisers: ["Lovable Labs Inc."] },
  { name: "Replit", domains: ["replit.com"], advertisers: ["Replit, Inc"] },
  { name: "Bolt", domains: ["bolt.new"], advertisers: ["StackBlitz, Inc."] },
  // v0 belongs to Vercel. Only ads that point to v0's own domains are asked for: Vercel's
  // other ads are never used to stand in for v0.
  { name: "v0", domains: ["v0.app", "v0.dev"], advertisers: ["Vercel Inc."] },
];

/** The zone the marketers work in. Dates and the week are read in this zone. */
export const TIMEZONE = "Asia/Jerusalem";

/** Where the source keeps ad images. No other link is sent to the model or shown as an image. */
export const AD_IMAGE_HOST = "tpc.googlesyndication.com";
// The rule for an ad image link lives with the engine, which checks every link it is given.
export { AD_IMAGE_URL } from "./core/signal.ts";
