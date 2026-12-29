import { type KindName, type SessionId, ThingsList } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";

const PROJECT = "benv.projects.project" as KindName;
const LIST = ["list"] as const;

/** Projects treats the non-main conversations of a session with its own Project thing as threads. */
export function useReplyHelpers(session: SessionId, conversation: ConversationKey): boolean {
	const main = useMainConversation(session);
	const secondary = main.kind === "ready" && main.main !== conversation;
	const projects = useHeld(
		ThingsList,
		secondary ? { workspace: session, kind: PROJECT, from: "here" } : undefined,
		LIST,
	);
	// Don't mount helper reads or paint while a secondary conversation's scope is still unknown.
	return (
		main.kind === "ready" &&
		(!secondary ||
			(projects.kind === "ready" && !projects.held.data.list.rows.some((row) => row.from === null && row.available)))
	);
}
