// Checks on the repository itself: what must never be written into it, and what the
// engine's code must never do.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { cleanText } from "../src/core/hygiene.ts";
import { configSecrets, FIXTURE_PATH, plantedComments, REPO_ROOT, windows } from "./helpers.ts";

// The files that make up this repository. Result files that someone writes into the folder
// while trying the commands are not part of it, so they are not scanned.
const TRACKED_DIRS = ["src", "test", "bin", "scripts", "docs", "recordings", "state", ".github"];
const TRACKED_ROOT_FILES =
  /^(?:[^/]+\.md|package\.json|package-lock\.json|tsconfig\.json|biome\.json|vitest\.config\.ts|run|\.gitignore)$/;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}
function files(root: string): string[] {
  const inDirs = TRACKED_DIRS.flatMap((dir) => walk(join(root, dir)));
  const atRoot = readdirSync(root)
    .filter((name) => TRACKED_ROOT_FILES.test(name))
    .map((name) => join(root, name));
  return [...inDirs, ...atRoot];
}
const rel = (path: string) => relative(REPO_ROOT, path).split(sep).join("/");
const allFiles = files(REPO_ROOT);
const coreFiles = allFiles.filter((f) => rel(f).startsWith("src/core/"));
const srcFiles = allFiles.filter((f) => rel(f).startsWith("src/") || rel(f).startsWith("bin/"));

describe("planted text and secrets stay inside the fixture", () => {
  it("finds no part of the planted comment in any other file", () => {
    const needles = plantedComments().flatMap((comment) => windows(comment, 20));
    expect(needles.length).toBeGreaterThan(0);
    const hits: string[] = [];
    for (const file of allFiles) {
      if (file === FIXTURE_PATH) continue;
      const flat = readFileSync(file, "utf8").toLowerCase().replace(/\s+/g, " ");
      if (needles.some((needle) => flat.includes(needle))) hits.push(rel(file));
    }
    expect(hits).toEqual([]);
  });

  it("finds the sample's config secret in no other file", () => {
    const secrets = configSecrets();
    expect(secrets.length).toBeGreaterThan(0);
    const hits = allFiles.filter((file) => {
      if (file === FIXTURE_PATH) return false;
      const text = readFileSync(file, "utf8");
      return secrets.some((secret) => text.includes(secret));
    });
    expect(hits.map(rel)).toEqual([]);
  });
});

describe("credentials", () => {
  it("has no API key in any file, and keeps the local key file out of git", () => {
    // The shape of an Anthropic key: the prefix, then a long run of key characters.
    const keyShape = new RegExp(`${["sk", "ant"].join("-")}-[A-Za-z0-9_-]{20,}`);
    const hits = allFiles.filter((file) => keyShape.test(readFileSync(file, "utf8")));
    expect(hits.map(rel)).toEqual([]);
    const ignored = readFileSync(join(REPO_ROOT, ".gitignore"), "utf8").split("\n");
    expect(ignored).toContain(".env");
    expect(ignored).toContain(".env.*");
  });

  it("gives the key to the SDK only: no source file reads it from the environment", () => {
    for (const file of srcFiles) {
      expect(
        /ANTHROPIC_API_KEY/.test(readFileSync(file, "utf8")) && !rel(file).endsWith("cli.ts"),
        rel(file),
      ).toBe(false);
    }
    // The command line names the variable only in its help text.
    const cli = readFileSync(join(REPO_ROOT, "src", "cli.ts"), "utf8");
    expect(cli).not.toMatch(/process\.env\b/);
  });
});

describe("the repository's own files", () => {
  it("contain no invisible characters (they are written as visible escapes)", () => {
    const hits = allFiles.filter((file) => {
      if (
        rel(file).startsWith("recordings/") ||
        rel(file).startsWith("state/") ||
        file === FIXTURE_PATH ||
        (!/\.(ts|cjs|js|json|md|yml|yaml)$/.test(file) && rel(file) !== "run")
      )
        return false;
      return cleanText(readFileSync(file, "utf8")).flags.includes("hidden_characters");
    });
    expect(hits.map(rel)).toEqual([]);
  });
});

describe("what the engine's code never does", () => {
  it("never reads the input's config block", () => {
    const secretField = ["demo", "key"].join("_");
    for (const file of srcFiles) {
      const code = readFileSync(file, "utf8");
      expect(code.includes(secretField), rel(file)).toBe(false);
      expect(/\.config\b|\[\s*["'`]config["'`]\s*\]|\{[^}]*\bconfig\b[^}]*\}\s*=/.test(code), rel(file)).toBe(
        false,
      );
    }
  });

  it("never looks at the model score", () => {
    const scoreField = ["predicted", "ctr"].join("_");
    for (const file of srcFiles)
      expect(readFileSync(file, "utf8").includes(scoreField), rel(file)).toBe(false);
  });

  it("is pure: no files, no network, no clock, no environment, no randomness in src/core", () => {
    const banned =
      /from\s+["']node:|\brequire\(|\bfetch\(|\bprocess\.|\bDate\.now\(|\bnew Date\(\)|\bMath\.random\(/;
    expect(coreFiles.length).toBeGreaterThan(5);
    for (const file of coreFiles) {
      expect(banned.test(readFileSync(file, "utf8")), rel(file)).toBe(false);
    }
  });

  it("never branches on what an id looks like", () => {
    // Ids are compared and echoed. Nothing may test their prefix or pattern.
    const sniff =
      /\bid\b[^;\n]*\.(?:startsWith|endsWith|match|includes|slice|split|test)\(|["'`](?:sg|pr|ad)-/;
    for (const file of srcFiles) {
      expect(sniff.test(readFileSync(file, "utf8")), rel(file)).toBe(false);
    }
  });
});
