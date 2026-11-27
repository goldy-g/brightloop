// Checks on wording that reaches the marketer: the brand's banned words, and claims about results.

/** Whole words, any letter case. "game-changing", "game changing" and "gamechanging" all match. */
export function bannedPatterns(words: string[]): RegExp[] {
  const patterns: RegExp[] = [];
  for (const word of words) {
    const parts = word
      .toLowerCase()
      .split(/[-\s]+/)
      .filter((part) => part.length > 0)
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    if (parts.length === 0) continue;
    patterns.push(new RegExp(`(?<![\\p{L}\\p{N}])${parts.join("[-\\s]*")}(?![\\p{L}\\p{N}])`, "iu"));
  }
  return patterns;
}

export function usesBanned(text: string, patterns: RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(text));
}

// A statement about how an ad does, will do, or what it costs. The app has no such data, so a
// sentence like this can only be a guess. It is a tripwire for text a model wrote.
const RESULT_CLAIM =
  /\b(?:cpa|ctr|cpc|cpm|roas)\b|\bcost per (?:acquisition|click|lead|install|signup)\b|\b(?:best|top|high|well|strong|poor(?:ly)?|under|out)[- ]?perform(?:ing|s|er|ers|ed)?\b|\bperform(?:s|ed|ing)?\s+(?:well|best|better|strongly|poorly|badly)\b|\b(?:the|this|these)\s+ads?\s+(?:perform|performs|convert|converts|work|works|win|wins)\b|\bconversion rates?\b|\bclick[- ]through\b|\bpredict\w*|\bforecast\w*|\b(?:expected|likely|projected|bound|sure) to (?:perform|convert|win|succeed|work)\b/i;

export function makesResultClaim(text: string): boolean {
  return RESULT_CLAIM.test(text);
}
