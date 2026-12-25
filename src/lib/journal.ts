export interface JournalMeta {
  title: string;
  description: string;
  pubDate: Date;
  tags: string[];
  draft: boolean;
}

export interface JournalEntryLike {
  id: string;
  body?: string;
  data: JournalMeta;
}

export function getPublishedJournalEntries<T extends JournalEntryLike>(
  entries: readonly T[],
): T[] {
  return entries
    .filter((entry) => !entry.data.draft)
    .toSorted(
      (a, b) => b.data.pubDate.getTime() - a.data.pubDate.getTime(),
    );
}

export function formatJournalDate(date: Date): string {
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function estimateReadingMinutes(body = ""): number {
  const words = body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/^\s*(?:import|export)\s.+$/gm, " ")
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, " ")
    .replace(/<[A-Za-z][\s\S]*?\/?>/g, " ")
    .replace(/<\/[A-Za-z][^>]*>/g, " ")
    .replace(/[#>*_`[\]()-]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(1, Math.round(words / 220));
}
