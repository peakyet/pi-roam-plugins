import { sentences } from "peakyet-next-prompts/analysis";
import type { Positions } from "peakyet-next-prompts/contract";

/** Resolve saved IDs with the same splitter and mode that produced them. */
export function savedQuotes(markdown: string, { whole, indices }: Positions): string[] {
	const lines = sentences(markdown, whole);
	return indices.flatMap((i) => (lines[i] ? [lines[i]] : []));
}
