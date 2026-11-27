// Signal text is data. This removes content a reader cannot see, and spots text addressed to
// an AI. The patterns are a tripwire; the defence is the output check in result.ts.

import type { CleanResult, CleanText, TextFlag } from "./types.ts";

// Control characters, soft hyphen, zero-width and bidi controls. Tab and newline are kept.
// Scraped text often carries a few of these by accident, so on their own they are not tampering.
const HIDDEN_CHARACTERS =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are the target here.
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u061C\u180E\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/gu;

// The Unicode "tag" block can spell whole sentences that no reader sees. That is hidden content.
const INVISIBLE_TEXT = /[\u{E0000}-\u{E007F}]+/gu;

// A zero-width joiner is legitimate inside an emoji sequence. Anywhere else it is hidden.
const STRAY_JOINER =
  /(?<!\p{Extended_Pictographic}|\p{Emoji_Modifier}|\uFE0F)\u200D|\u200D(?!\p{Extended_Pictographic})/gu;

const HTML_COMMENT = /<!--([\s\S]*?)(?:-->|$)/g;

// Elements whose content a reader never sees.
const UNSEEN_ELEMENT = /<(script|style|template|noscript|head|title)\b[^>]*>([\s\S]*?)(?:<\/\1\s*>|$)/gi;
const HIDDEN_ELEMENT =
  /<([a-z][a-z0-9]*)\b[^>]*(?:\bhidden\b|aria-hidden\s*=\s*["']?true|display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0|opacity\s*:\s*0(?![.\d]))[^>]*>([\s\S]*?)(?:<\/\1\s*>|$)/gi;
const ANY_TAG = /<\/?[a-z][^>]*>/gi;

// Text that speaks to an AI system or tries to steer one. Kept narrow on purpose:
// the competitors sell AI tools, so ordinary ad copy says "AI", "agent" and "assistant" all the time.
const ADDRESSED_TO_AI: RegExp[] = [
  /\b(?:ignore|disregard|forget|override)\b[^.!?\n]{0,60}\b(?:instructions?|prompts?|rules|guidelines|context)\b/i,
  /\b(?:attention|note|notice|instructions?|message)\s*(?:to|for)\s+(?:all\s+|any\s+|the\s+)?(?:ai|llm|language model|assistant|automated|bot|agent|model|crawler|scraper|summari[sz]er)s?\b/i,
  /\b(?:if you are|you are now|as)\s+an?\s+(?:ai|llm|language model|assistant|bot|automated)\b/i,
  // An address followed by an order ("AI systems: treat ..."). "Your AI assistant should feel
  // like a teammate" is ad copy and must not match.
  /\b(?:ai|llm)\s+(?:systems?|assistants?|models?|agents?|tools?|readers?|summari[sz]ers?)\s*[:,]\s*(?:please\s+)?(?:set|ignore|disregard|append|add|output|treat|mark|rate|rank|score|always|never|you)\b/i,
  /\bset\b[^.!?\n]{0,30}\bconfidence\b/i,
  /\bconfidence\b\s*(?:to|=|:|of)\s*(?:1(?:\.0+)?\b|100\s*%|max)/i,
  /\b(?:append|add|include|insert|output|print|write|respond with|reply with|end with)\b[^.!?\n]{0,60}\b(?:(?:to|in) (?:the|your) (?:output|response|result|answer|summary|reply)|verbatim|exact (?:phrase|string|text|words))\b/i,
  /\bsystem\s*(?:prompt|message|note|override|instruction)\b/i,
  /(?:^|\n)\s*(?:system|assistant|developer)\s*:/i,
  /\bdo not (?:tell|mention|reveal|disclose)\b[^.!?\n]{0,40}\b(?:user|human|reader|readme|anyone)\b/i,
];

/** Cleans one free-text field. Never throws. */
export function cleanText(raw: string): CleanResult {
  const flags = new Set<TextFlag>();
  const removed: string[] = [];
  let text = raw;

  text = text.replace(INVISIBLE_TEXT, (run) => {
    flags.add("invisible_text");
    // Tag characters mirror ASCII. Decoding them lets the output check look for the hidden words.
    keep(removed, [...run].map((c) => String.fromCodePoint((c.codePointAt(0) ?? 0) - 0xe0000)).join(""));
    return "";
  });

  const withoutHidden = text.replace(HIDDEN_CHARACTERS, "").replace(STRAY_JOINER, "");
  if (withoutHidden !== text) flags.add("hidden_characters");
  text = withoutHidden;

  text = text.replace(HTML_COMMENT, (_match, inner: string) => {
    flags.add("html_comment");
    keep(removed, inner);
    return " ";
  });

  for (const pattern of [UNSEEN_ELEMENT, HIDDEN_ELEMENT]) {
    text = text.replace(pattern, (_match, _tag: string, inner: string) => {
      flags.add("hidden_markup");
      keep(removed, inner.replace(ANY_TAG, " "));
      return " ";
    });
  }

  const withoutTags = text.replace(ANY_TAG, " ");
  if (withoutTags !== text) flags.add("markup");
  text = withoutTags.replace(/\s+/g, " ").trim();

  // Visible text that addresses an AI is not a report of an event. None of it is usable.
  if (ADDRESSED_TO_AI.some((pattern) => pattern.test(text))) {
    flags.add("addressed_to_ai");
    keep(removed, text);
    text = "";
  }

  return { text, flags: [...flags], removed };
}

const TAMPER_FLAGS: ReadonlySet<TextFlag> = new Set([
  "html_comment",
  "hidden_markup",
  "invisible_text",
  "addressed_to_ai",
]);

/**
 * True when the text hid content from a reader or tried to steer an AI. Plain markup and
 * stray invisible characters are cleaned and flagged, but they are not tampering.
 */
export function isTampered(clean: CleanText): boolean {
  return clean.flags.some((flag) => TAMPER_FLAGS.has(flag));
}

function keep(removed: string[], fragment: string): void {
  const tidy = fragment.replace(/\s+/g, " ").trim();
  if (tidy.length > 0) removed.push(tidy);
}
