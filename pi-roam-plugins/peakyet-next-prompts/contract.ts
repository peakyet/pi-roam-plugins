import {
	arr,
	bool,
	int,
	nul,
	obj,
	oneOf,
	opt,
	Session,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { MAX_HIGHLIGHTS } from "./limits.ts";
import { extension } from "./plugin.ts";

/** Read-only, session-scoped. No browser may submit text or trigger a paid call. */
const Result = obj({
	conversation: ConversationKey,
	entry: int(),
	key: str(),
	source: opt(str()),
	phase: oneOf("pending", "ready", "fallback"),
	highlights: arr(str()),
	suggestions: arr(str()),
});
export type Insight = Static<typeof Result>;
export const Insights = extension.remote("insights", {
	version: 2,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: { recent: arr(Result) },
	ticks: { read: { gives: ["recent"] } },
});

/** Long-lived, session-private sentence positions. Never copy conversation text to the archive. */
export const MarkKey = { conversation: ConversationKey, key: str({ max: 80 }) };
export const Positions = obj({ whole: bool(), indices: arr(int({ min: 0 }), { max: MAX_HIGHLIGHTS }) });
export type Positions = Static<typeof Positions>;
export const SavedHighlights = extension.remote("saved-highlights", {
	version: 2,
	params: { session: SessionId, ...MarkKey },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: { positions: union([Positions, nul()]) },
	ticks: { read: { gives: ["positions"] } },
});
