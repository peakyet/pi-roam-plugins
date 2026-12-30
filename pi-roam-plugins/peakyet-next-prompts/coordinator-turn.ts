import type { Context, KindName, SessionId } from "@earendil-works/pi-roam/v1";
import { drawnInput, INPUT_ENTRY, inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import type { EntryId, EntryRecord, RunEndApi } from "@earendil-works/pi-roam/v1/worker";
import type { Holding } from "@earendil-works/pi-roam/v1/worker/harness";
import { finalText } from "./history.ts";

export const COORDINATOR_KIND = "badlogic.coordinator.coordinator" as KindName;

/** Only the immediate parent's live, readable Coordinator can identify its own chat. */
export function isCoordinatorChat(holding: Pick<Holding, "things"> | null | undefined, session: SessionId): boolean {
	const row = holding?.things.get(COORDINATOR_KIND)?.at(-1);
	if (row?.depth !== 1 || row.ref.state.value.kind !== "live" || !row.ref.granted.has("read")) return false;
	// The generic held-thing reference has no static definition of this optional plugin's state.
	const ref = row.ref as { readonly session?: { readonly value: unknown } };
	return ref.session?.value === session;
}

/** Read provenance and outcome from Pi's drawn entry, never from report text. */
export function answeredReport(entry: EntryRecord | undefined, conversation: RunEndApi["conversationId"]): boolean {
	if (entry?.kind !== "badlogic.coordinator.report" || entry.conversationId !== conversation) return false;
	const report = drawnInput(entry);
	if (report?.author?.kind !== "plugin" || report.author.plugin !== "badlogic.coordinator") return false;
	const { data } = report;
	return (
		data !== null &&
		typeof data === "object" &&
		!Array.isArray(data) &&
		data.outcome === "answered" &&
		typeof data.thread === "string" &&
		data.thread.length > 0
	);
}

/** Skip runs with another input, including a steer from an unrelated sender. Never read further conversation history. */
async function isolatedCompletion(
	api: Pick<RunEndApi, "entries" | "conversationId">,
	first: EntryId,
	answer: EntryId,
	ctx: Context,
): Promise<boolean> {
	if (first >= answer) return false;
	if (first + 1 === answer) return true;
	const { items, next } = await api.entries(
		{ minEntryId: (first + 1) as EntryId, maxEntryId: (answer - 1) as EntryId, order: "ascending" },
		256,
		undefined,
		ctx,
	);
	return (
		next === undefined &&
		items.every(
			(entry) =>
				entry.conversationId === api.conversationId &&
				entry.head === undefined &&
				entry.kind !== "pi.compaction" &&
				entry.kind !== INPUT_ENTRY &&
				inputAuthor(entry) === undefined &&
				!entry.model?.some((message) => message.role === "user"),
		)
	);
}

/** Return only the cleaned final answer of a run started by a verified Coordinator report. */
export async function coordinatorAnswer(
	api: Pick<RunEndApi, "entries" | "conversationId"> & {
		entry(id: EntryId, ctx: Context): Promise<EntryRecord | undefined>;
	},
	first: EntryId,
	answer: EntryId,
	eligible: () => boolean | undefined,
	ctx: Context,
) {
	if (!eligible() || !(await isolatedCompletion(api, first, answer, ctx))) return;
	if (!eligible()) return;
	const reply = await api.entry(answer, ctx);
	if (reply?.conversationId === api.conversationId) return finalText(reply);
}
