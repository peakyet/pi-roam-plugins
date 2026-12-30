import type { Context } from "@earendil-works/pi-roam/v1";
import { INPUT_ENTRY, inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import type { Cursor, EntryId, EntryRecord, RunEndApi } from "@earendil-works/pi-roam/v1/worker";
import { cleanText, labeled, sentences } from "./analysis.ts";
import { person } from "./personal.ts";
import { ALL, ANSWER_ONLY, type Config } from "./settings.ts";

export type Packing = "jsonl" | "messages" | "blocks";
export type Payload = string | string[] | { blocks: { type: "text"; text: string }[] };

// Select by the actual adapter, not model/provider names. Only personal Whole
// turns append complete pairs. Schedule and Coordinator triggers keep their framing.
export function packingFor(history: Config["history"], api: string, first: EntryRecord | undefined): Packing {
	if (history !== ALL || inputAuthor(first)?.kind !== "person") return "jsonl";
	if (api === "openai-responses") return "messages";
	if (api === "anthropic-messages") return "blocks";
	return "jsonl";
}

export type Pair = { q: string; a: string[] };

/** Never copy the sender, @-mention expansions, chat digest, images or tool results. */
export function question(entry: EntryRecord | undefined, whole = false): string | undefined {
	if (!entry || entry.kind !== INPUT_ENTRY) return;
	const sender = inputAuthor(entry);
	// Schedule verifies owner and session send access before delivering a job.
	const scheduled = sender?.kind === "plugin" && sender.plugin === "peakyet.schedule";
	if (!scheduled && !(sender?.kind === "person" && sender.person === person)) return;
	const message = entry.model?.[0];
	if (message?.role !== "user" || typeof message.content === "string") return;
	const text = saidParts(message.content, entry)
		.filter((p) => p.type === "text")
		.map((p) => p.text)
		.join(" ");
	return cleanText(text, whole)
		.replace(/\s+/gu, " ")
		.trim()
		.slice(0, whole ? undefined : 800);
}
export function finalText(entry: EntryRecord | undefined, whole = false) {
	const msg = entry?.model?.[0];
	if (msg?.role !== "assistant" || msg.stopReason !== "stop" || msg.content.some((c) => c.type === "toolCall")) return;
	const text = msg.content
		.filter((c) => c.type === "text")
		.map((c) => c.text)
		.join("\n\n");
	return { timestamp: msg.timestamp, lines: sentences(text, whole) };
}

// Read the conversation's own visible transcript from newest to oldest. Compaction
// entries contain summaries, not questions; never send them. Whole mode can keep
// paging behind such markers. Pair a reply only with its own author's question.
export async function previous(
	api: Pick<RunEndApi, "entries" | "conversationId">,
	first: EntryId,
	limit: number,
	ctx: Context,
	budget = { remaining: Infinity, trimmed: false },
	packing: Packing = "jsonl",
): Promise<Pair[]> {
	const pairs: Pair[] = [];
	const whole = limit === ALL;
	if ((!whole && limit <= 0) || first <= 1) return pairs;
	let cursor: Cursor | undefined;
	let pending: string[] | undefined;
	for (let page = 0; whole || page < 8; page++) {
		ctx.abortSignal?.throwIfAborted();
		const chunk = await api.entries({ maxEntryId: (first - 1) as EntryId, order: "descending" }, 32, cursor, ctx);
		for (const entry of chunk.items) {
			if (entry.conversationId !== api.conversationId) return pairs.reverse();
			if (entry.head !== undefined || entry.kind === "pi.compaction") {
				if (!whole) return pairs.reverse();
				continue;
			}
			const msg = entry.model?.[0];
			if (msg?.role === "assistant") {
				const final = finalText(entry, whole);
				if (final) {
					if (pending && !whole) return pairs.reverse();
					pending = final.lines;
				}
			} else if (msg?.role === "user") {
				const q = question(entry, whole);
				if (q === undefined && !whole) return pairs.reverse();
				if (q !== undefined && pending?.length) {
					const pair = { q, a: pending };
					if (whole) {
						// Reserve framing for each extra message or block instead of one JSONL newline.
						budget.remaining -= size(serialize(pair)) + (packing === "jsonl" ? 1 : 16);
						if (budget.remaining < 0) {
							budget.trimmed = true;
							return pairs.reverse();
						}
					}
					pairs.push(pair);
				}
				pending = undefined;
				if (!whole && pairs.length >= limit) return pairs.reverse();
			}
		}
		cursor = chunk.next;
		if (cursor === undefined) break;
	}
	return pairs.reverse();
}

const encoder = new TextEncoder();
function size(text: string) {
	return encoder.encode(text).length;
}

/** Use a conservative UTF-8 byte bound instead of guessing a provider's tokenizer.
 * Reserve space for instructions, provider formatting and the output. */
export function fitCurrent(current: Pair, window: number, system: string, outputReserve = 1024) {
	const room = Math.max(0, window - outputReserve - size(system) - 512);
	let bytes = size(serialize(current));
	const trimmed = bytes > room;
	if (trimmed) {
		// Keep the current reply's indices aligned with the original array.
		if (size(JSON.stringify(current.q)) > room / 3) current.q = current.q.slice(0, Math.floor(room / 12));
		bytes = size(JSON.stringify({ q: current.q, a: [] }));
		let kept = 0;
		for (const sentence of current.a) {
			const added = size(JSON.stringify(labeled(sentence, kept))) + (kept ? 1 : 0);
			if (bytes + added > room) break;
			kept++;
			bytes += added;
		}
		current.a = current.a.slice(0, kept);
	}
	return { remaining: room - bytes, trimmed };
}

function serialize({ q, a }: { q?: string; a: string[] }) {
	return JSON.stringify({ q, a: a.map(labeled) });
}

/** Serialize the same pair the same way on successive turns. No clock, changing
 * counters, selection metadata or per-turn prefixes. Short pairs replay verbatim. */
export function payload(history: Config["history"], prior: Pair[], current: Pair): string;
export function payload(history: Config["history"], prior: Pair[], current: Pair, packing: Packing): Payload;
export function payload(history: Config["history"], prior: Pair[], current: Pair, packing: Packing = "jsonl"): Payload {
	if (history === ALL) {
		const records = [...prior, current].map(serialize);
		if (packing === "messages") return records;
		if (packing === "blocks") {
			// Claude combines adjacent user turns. Keep one turn, with a stable
			// block per record for lookback from Pi's existing last-block marker.
			// Attach separators to the new block so earlier text never changes.
			return { blocks: records.map((line, i) => ({ type: "text", text: i ? `\n${line}` : line })) };
		}
		return records.join("\n");
	}
	const records =
		history > 0
			? prior.slice(-history).map(({ q, a }) => {
					let room = 1100;
					const brief: string[] = [];
					for (const line of a) {
						if (line.length > room) break;
						brief.push(line);
						room -= line.length;
					}
					return serialize({ q: q.slice(0, 500), a: brief });
				})
			: [];
	records.push(serialize(history === ANSWER_ONLY ? { a: current.a } : current));
	return records.join("\n");
}
