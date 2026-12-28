// The plugin's contract shared by its server and its page: a `LivePage` object for one machine at one workspace
// (a session), which hands out a signed address of the live route for an HTML file of the project and sends a question
// about a selected passage or area to that session's agent.

import { lit, method, obj, oneOf, Server, type Static, str, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { livePagePlugin } from "./plugin.ts";

/** A question from the live preview: the file, the selection (or area), the question and a snapshot of the page. */
export const AskInput = obj({
	/** The full path of the HTML file the question is about. */
	path: str({ min: 1, max: 2000 }),
	/** The page's title. */
	title: str({ max: 300 }),
	/** Whether the person selected text or picked an area. */
	askKind: oneOf("text", "area"),
	/** What the person asked. */
	question: str({ min: 1, max: 4000 }),
	/** The selected text, or the text of the area picked. */
	quote: str({ max: 8000 }),
	/** The section the selection is in (`#id — heading`, or empty). */
	section: str({ max: 400 }),
	/** The rendered text of the page when the question was asked. */
	snapshot: str({ max: 16000 }),
});
export type AskInput = Static<typeof AskInput>;

/**
 * One machine's live page addresses at one workspace (session): `url` signs the live route for a file of the project,
 * `ask` sends a question about it to the session's agent through `AgentConversation.submit` (a person with Send).
 * Admitted for any person; what each method does is checked inside.
 */
export const LivePage = livePagePlugin.remote("live", {
	version: 1,
	params: { workspace: WorkspaceId, machine: MachineId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		/** The live route's address for HTML file `path`, carrying a capability token for the project's files. */
		url: method(obj({ path: str({ min: 1, max: 2000 }) }), obj({ url: str() })),
		/** Sends the question `ask` to the session's agent, as the calling person. */
		ask: method(AskInput, obj({ sent: lit(true) })),
	},
});
