import type { Context } from "@earendil-works/pi-roam/v1";
import { conversationKey, INPUT_ENTRY, inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import type { EntryId, EntryRecord, RunEndApi } from "@earendil-works/pi-roam/v1/worker";
import type { Holding, KnownSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { finalText } from "./history.ts";
import { firstProject, PROJECT_KIND } from "./project-options.ts";

/** Project reports don't send a question or any prior Q&A, regardless of the global history setting. */
export const PROJECT_HISTORY = -1;

/** Check trusted Pi provenance and the owner's explicit opt-in for this installed project. No report text is read. */
export function projectCompletion(
	entry: EntryRecord | undefined,
	conversation: RunEndApi["conversationId"],
	session: string,
	settings: Pick<KnownSettings, "main" | "conversations">,
	holding: Pick<Holding, "things"> | null | undefined,
	project: string | null,
): boolean {
	if (!project || entry?.kind !== INPUT_ENTRY || entry.conversationId !== conversation) return false;
	if (conversationKey(conversation) !== settings.main) return false;
	const author = inputAuthor(entry);
	if (author?.kind !== "subagent" || author.outcome !== "answered" || author.conversation === settings.main)
		return false;
	if (!settings.conversations.get(author.conversation)?.name) return false;

	const local = firstProject(
		(holding?.things.get(PROJECT_KIND) ?? []).filter((row) => row.depth === 0 && row.workspace === session),
	);
	return local?.thing === project && local.ref.state.value.kind === "live" && local.ref.granted.has("read");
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
				entry.model?.[0]?.role !== "user",
		)
	);
}

/** Return only the cleaned final answer of a run started by a verified project report. */
export async function projectAnswer(
	api: Pick<RunEndApi, "entries" | "conversationId"> & {
		entry(id: EntryId, ctx: Context): Promise<EntryRecord | undefined>;
	},
	first: EntryId,
	answer: EntryId,
	eligible: () => boolean | undefined,
	ctx: Context,
) {
	if (!eligible() || !(await isolatedCompletion(api, first, answer, ctx))) return;
	const reply = await api.entry(answer, ctx);
	if (reply?.conversationId === api.conversationId) return finalText(reply);
}
