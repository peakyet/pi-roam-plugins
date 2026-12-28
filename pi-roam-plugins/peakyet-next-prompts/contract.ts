import { arr, int, obj, oneOf, opt, Session, SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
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
