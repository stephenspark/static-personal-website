import { describe, expect, it } from "vitest";
import {
  estimateReadingMinutes,
  formatJournalDate,
  getPublishedJournalEntries,
  type JournalEntryLike,
} from "../src/lib/journal";

function makeEntry(
  id: string,
  date: string,
  overrides: Partial<JournalEntryLike["data"]> = {},
): JournalEntryLike {
  return {
    id,
    body: "Sample journal body.",
    data: {
      title: `Entry ${id}`,
      description: `Description for ${id}`,
      pubDate: new Date(date),
      tags: ["bouldering"],
      draft: false,
      ...overrides,
    },
  };
}

describe("journal helpers", () => {
  it("filters out drafts and sorts published entries newest-first without mutating input", () => {
    const entries = [
      makeEntry("older", "2026-06-01T00:00:00Z"),
      makeEntry("draft-entry", "2026-12-30T00:00:00Z", { draft: true }),
      makeEntry("newest", "2026-12-25T00:00:00Z"),
      makeEntry("middle", "2026-09-10T00:00:00Z"),
    ];
    const originalOrder = entries.map((e) => e.id);

    const published = getPublishedJournalEntries(entries);

    expect(published.map((e) => e.id)).toEqual(["newest", "middle", "older"]);
    expect(entries.map((e) => e.id)).toEqual(originalOrder);
  });

  it("formats dates in UTC so YYYY-MM-DD frontmatter dates do not shift a day", () => {
    expect(formatJournalDate(new Date("2026-12-25T00:00:00Z"))).toBe(
      "Dec 25, 2026",
    );
    expect(formatJournalDate(new Date("invalid"))).toBe("");
  });

  it("estimates reading time with a 1-minute minimum and ignores MDX imports and JSX/SVG tags", () => {
    expect(estimateReadingMinutes("")).toBe(1);
    expect(estimateReadingMinutes("Short note.")).toBe(1);
    expect(estimateReadingMinutes("word ".repeat(440))).toBe(2);
    expect(
      estimateReadingMinutes(
        `import LineChart from "../../components/LineChart.astro";\n\nShort note.\n\n<LineChart data={[${"{ x: 2020, y: 500 }, ".repeat(80)}]} />`,
      ),
    ).toBe(1);
  });
});
