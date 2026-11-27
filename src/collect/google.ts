// Adapter for Google's Ads Transparency Center (adstransparency.google.com). The site has no
// documented API: this sends the search request the public page sends when a visitor filters
// by landing domain and date, with no login and no key. Field meanings, from real answers:
//
//   "1"  list of ads, each with:
//          "1" advertiser reference   "2" ad reference   "12" advertiser's legal name
//          "6" first shown (seconds)  "7" last shown (seconds)   "14" landing domain
//          "4" format: 1 text, 2 image, 3 video   "3" the ad itself, as an image or a preview script
//   "2"  token for the next page (not used: one page per domain)
//   "4", "5"  lower and upper bound of how many ads match
//
// Everything in an answer is untrusted data. Each value is checked before it is used.

import { toUtcIso } from "../core/time.ts";
import { isObject } from "../core/util.ts";
import type { HttpRequest } from "../recording.ts";
import { AD_IMAGE_URL } from "../sources.ts";

export const SOURCE_NAME = "Google Ads Transparency Center";
export const SEARCH_URL =
  "https://adstransparency.google.com/anji/_/rpc/SearchService/SearchCreatives?authuser=";
/** One page per domain. The source allows up to 100 ads in a page. */
export const PAGE_SIZE = 100;

const ADVERTISER_REF = /^AR\d{6,30}$/;
const CREATIVE_REF = /^CR\d{6,30}$/;
const DOMAIN = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const FORMATS: Record<number, string> = { 1: "text", 2: "image", 3: "video" };
const IMAGE_TAG = /^<img src="([^"]+)"[^<>]*>$/;

/**
 * The search for ads with this landing domain that were shown on one given day.
 * `day` is a calendar date, YYYY-MM-DD. The source's end date is exclusive.
 */
export function searchRequest(domain: string, day: string): HttpRequest {
  const start = Number(day.replaceAll("-", ""));
  const end = Number(nextDay(day).replaceAll("-", ""));
  const query = {
    "2": PAGE_SIZE,
    "3": { "6": start, "7": end, "12": { "1": domain, "2": true } },
    "7": { "1": 1, "2": 0, "3": 2376 },
  };
  return { method: "POST", url: SEARCH_URL, form: { "f.req": JSON.stringify(query) } };
}

interface CollectedAd {
  ref: string;
  advertiserRef: string;
  advertiser: string;
  firstShown: string;
  lastShown: string;
  format: string;
  landingDomain: string | null;
  /** The ad's page on the source, for a person to open. */
  url: string;
  /** The ad as an image, when the source gives one. */
  imageUrl: string | null;
}

interface ParsedAnswer {
  ads: CollectedAd[];
  /** Entries in the answer that could not be used. */
  unusable: number;
  /** How many ads match in total, as the source reports it: a lower and an upper bound. */
  totalBetween: [number, number] | null;
  hasMore: boolean;
  /** Set when the body is not the expected kind of answer at all. */
  problem: string | null;
}

export function parseAnswer(body: string): ParsedAnswer {
  const out: ParsedAnswer = { ads: [], unusable: 0, totalBetween: null, hasMore: false, problem: null };
  let root: unknown;
  try {
    root = JSON.parse(body);
  } catch {
    out.problem = "the answer was not JSON";
    return out;
  }
  if (!isObject(root)) {
    out.problem = "the answer was not an object";
    return out;
  }
  const fields = root;
  const list = fields["1"];
  if (list === undefined) return out; // an empty answer: no ads match
  if (!Array.isArray(list)) {
    out.problem = "the answer's list of ads was not a list";
    return out;
  }
  const low = Number(fields["4"]);
  const high = Number(fields["5"]);
  if (Number.isFinite(low) && Number.isFinite(high) && high >= low) out.totalBetween = [low, high];
  out.hasMore = typeof fields["2"] === "string" && fields["2"].length > 0;

  for (const raw of list) {
    const ad = readAd(raw);
    if (ad) out.ads.push(ad);
    else out.unusable++;
  }
  return out;
}

function readAd(raw: unknown): CollectedAd | null {
  if (!isObject(raw)) return null;
  const f = raw;
  const advertiserRef = f["1"];
  const ref = f["2"];
  if (typeof advertiserRef !== "string" || !ADVERTISER_REF.test(advertiserRef)) return null;
  if (typeof ref !== "string" || !CREATIVE_REF.test(ref)) return null;
  const firstShown = readTime(f["6"]);
  const lastShown = readTime(f["7"]);
  if (firstShown === null || lastShown === null) return null;
  const advertiser = typeof f["12"] === "string" ? f["12"].slice(0, 200) : "";
  const domain =
    typeof f["14"] === "string" && DOMAIN.test(f["14"].toLowerCase()) ? f["14"].toLowerCase() : null;
  const format = typeof f["4"] === "number" ? (FORMATS[f["4"]] ?? "other") : "other";
  return {
    ref,
    advertiserRef,
    advertiser,
    firstShown,
    lastShown,
    format,
    landingDomain: domain,
    url: `https://adstransparency.google.com/advertiser/${advertiserRef}/creative/${ref}?region=anywhere`,
    imageUrl: readImage(f["3"]),
  };
}

function readTime(raw: unknown): string | null {
  if (!isObject(raw)) return null;
  const seconds = Number(raw["1"]);
  // Between the years 2000 and 2100: anything else is not a plausible time for an ad.
  if (!Number.isInteger(seconds) || seconds < 946_684_800 || seconds > 4_102_444_800) return null;
  return toUtcIso(new Date(seconds * 1000));
}

function readImage(raw: unknown): string | null {
  const inner = isObject(raw) ? raw["3"] : null;
  const tag = isObject(inner) ? inner["2"] : null;
  const src = typeof tag === "string" ? IMAGE_TAG.exec(tag)?.[1] : undefined;
  return src !== undefined && AD_IMAGE_URL.test(src) ? src : null;
}

function nextDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}
