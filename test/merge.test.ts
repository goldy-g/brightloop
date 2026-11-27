import { describe, expect, it } from "vitest";
import { buildUnits } from "../src/core/merge.ts";
import { parseSignals } from "../src/core/parse.ts";
import { scanIds } from "../src/core/scan.ts";
import { TAMPERED_CAP, TRUST_CAPS } from "../src/core/trust.ts";
import { ad, cases, fixtureText, launch } from "./helpers.ts";

function units(input: unknown) {
  const text = typeof input === "string" ? input : JSON.stringify(input);
  return buildUnits(parseSignals(scanIds(text)).signals);
}
const groups = (input: unknown) => units(input).map((u) => u.members.map((m) => m.id));

describe("merging two reports of one event", () => {
  it("merges the sample's double report, and nothing else", () => {
    expect(groups(fixtureText())).toEqual([
      ["pr-401"],
      ["pr-402"],
      ["ad-117"],
      ["ad-118"],
      ["sg-301", "sg-302"],
      ["sg-303"],
      ["sg-304"],
    ]);
  });

  it("does it from the content, not from the ids", () => {
    const input = cases([
      launch("zz-9", { source: "x.com/@replit", ts: "2026-10-24T23:30:00+03:00" }),
      launch(17, {
        source: "techblog.example",
        ts: "2026-10-24 20:30 UTC",
        text: "Replit rolls out Agent 4 to all tiers.",
      }),
    ]);
    expect(groups(input)).toEqual([["zz-9", 17]]);
  });

  it("gives the merged event the trust of its best source, and no more", () => {
    const [merged] = units(
      cases([
        launch("a", { source: "x.com/@replit" }),
        launch("b", { source: "techblog.example", text: "Replit rolls out Agent 4 to all tiers." }),
      ]),
    );
    expect(merged?.members.length).toBe(2);
    expect(merged?.trust).toEqual({ tier: "third_party", cap: TRUST_CAPS.third_party });
  });

  it("keeps reports apart when they differ in competitor, type, time or subject", () => {
    expect(groups(cases([launch("a"), launch("b", { competitor: "Bolt", source: "bolt.new" })])).length).toBe(
      2,
    );
    expect(groups(cases([launch("a"), launch("b", { type: "pricing" })])).length).toBe(2);
    expect(groups(cases([launch("a"), launch("b", { ts: "2026-10-22T13:00:00Z" })])).length).toBe(2);
    expect(groups(cases([launch("a"), launch("b", { text: "New office opens in Berlin." })])).length).toBe(2);
  });

  it("links a chain of reports that are each close to the next", () => {
    const input = cases([
      launch("a", { ts: "2026-10-22T10:00:00Z" }),
      launch("b", { ts: "2026-10-22T11:30:00Z" }),
      launch("c", { ts: "2026-10-22T13:00:00Z" }),
    ]);
    expect(groups(input)).toEqual([["a", "b", "c"]]);
  });

  it("treats the same ad listed twice as one ad", () => {
    expect(groups(cases([ad("a"), ad("b", { text: "ship your MVP,  before monday" })]))).toEqual([
      ["a", "b"],
    ]);
  });

  it("joins listings of one ad only when their dates overlap or touch", () => {
    const run = (first_seen: string, last_seen: string) => ({ first_seen, last_seen });
    const touching = cases([
      ad("a", run("2026-08-01", "2026-08-31")),
      ad("b", run("2026-09-01", "2026-10-19")),
    ]);
    expect(groups(touching)).toEqual([["a", "b"]]);
    const overlapping = cases([
      ad("a", run("2026-08-01", "2026-09-15")),
      ad("b", run("2026-09-01", "2026-10-19")),
    ]);
    expect(groups(overlapping)).toEqual([["a", "b"]]);
    const gap = cases([ad("a", run("2026-08-01", "2026-08-31")), ad("b", run("2026-09-03", "2026-10-19"))]);
    expect(groups(gap)).toEqual([["a"], ["b"]]);
    // Three listings: the middle one bridges the other two, whatever the input order.
    const bridged = cases([
      ad("late", run("2026-10-01", "2026-10-19")),
      ad("early", run("2026-08-01", "2026-08-31")),
      ad("middle", run("2026-08-20", "2026-10-02")),
    ]);
    expect(groups(bridged)).toEqual([["late", "early", "middle"]]);
  });

  it("keeps ads apart when the text, the channel or the competitor differs", () => {
    expect(groups(cases([ad("a"), ad("b", { text: "Ship your MVP before Friday." })])).length).toBe(2);
    expect(groups(cases([ad("a"), ad("b", { channel: "google" })])).length).toBe(2);
    expect(groups(cases([ad("a"), ad("b", { competitor: "Bolt" })])).length).toBe(2);
  });

  it("caps the trust of a unit whose only source hid text in it", () => {
    const [unit] = units(cases([launch("a", { text: "Agent 4 is live. <!-- unseen -->" })]));
    expect(unit?.tampered).toBe(true);
    expect(unit?.trust.cap).toBe(TAMPERED_CAP);
  });
});
