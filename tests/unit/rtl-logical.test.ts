import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// CLAUDE.md rule 15: layout uses Tailwind LOGICAL utilities; physical left/right ones are forbidden.
const FORBIDDEN =
  /(?<![\w-])-?(?:m[lr]|p[lr]|left|right|border-[lr]|rounded-[lr]|rounded-t[lr]|rounded-b[lr]|text-(?:left|right)|float-(?:left|right)|scroll-m[lr]|scroll-p[lr])(?:-[\w./[\]%-]+)?(?![\w-])/g;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(tsx|css)$/.test(name)) out.push(p);
  }
  return out;
}

/** Only inspect string literals / className values, not arbitrary identifiers. */
function classLiterals(src: string): string[] {
  return [...src.matchAll(/(["'`])((?:\\.|(?!\1).)*)\1/gs)].map((m) => m[2] ?? "");
}

describe("RTL: no physical direction utilities", () => {
  const files = [...walk("src/app"), ...walk("src/components")];
  it("scans some files", () => expect(files.length).toBeGreaterThan(5));
  for (const file of files) {
    it(file.replaceAll("\\", "/"), () => {
      const src = readFileSync(file, "utf8");
      const hits = classLiterals(src)
        .filter((s) => s.includes(" ") || /^[\w:[\]./-]+$/.test(s))
        .flatMap((s) => s.match(FORBIDDEN) ?? []);
      expect(hits).toEqual([]);
    });
  }
  it("detector catches violations (self-test)", () => {
    for (const bad of [
      "ml-2",
      "pr-4",
      "text-left",
      "border-r",
      "rounded-l-md",
      "md:left-0",
      "-mr-1",
    ]) {
      expect(bad.match(FORBIDDEN), bad).not.toBeNull();
    }
    for (const ok of [
      "ms-2",
      "pe-4",
      "text-start",
      "border-e",
      "rounded-s-md",
      "start-0",
      "mx-2",
      "size-4",
    ]) {
      expect(ok.match(FORBIDDEN), ok).toBeNull();
    }
  });
});
