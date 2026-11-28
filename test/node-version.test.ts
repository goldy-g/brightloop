import { createRequire } from "node:module";
import { expect, test } from "vitest";

const { isSupported }: { isSupported(version: string): boolean } = createRequire(import.meta.url)(
  "../bin/check-node.cjs",
);

test("Node.js older than 22.18 is refused", () => {
  expect(isSupported("18.20.4")).toBe(false);
  expect(isSupported("20.11.0")).toBe(false);
  expect(isSupported("22.17.9")).toBe(false);
});

test("Node.js 22.18 and newer is accepted", () => {
  expect(isSupported("22.18.0")).toBe(true);
  expect(isSupported("24.0.0")).toBe(true);
  expect(isSupported("26.5.0")).toBe(true);
});
