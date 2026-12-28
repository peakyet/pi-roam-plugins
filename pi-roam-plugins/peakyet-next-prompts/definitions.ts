import { lit, method, obj, plugin, Server, str, union, unknown, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ModelId, ProviderId } from "@earendil-works/pi-roam/v1/providers";

/** Pi Roam 1.12 compatibility adapter. SessionModels.definition alone lacks the
 * revision required by configured providers. This worker-only, read-only RPC
 * returns the offered definition and revision as one snapshot, never auth.
 * The serving plugin applies the session's live Use check. No server handler or
 * import of Pi internals here. A different protocol must fail closed. */
export const Definitions = plugin("pi.providers").remote("worker-definitions", {
	version: 1,
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		definition: method(
			obj({ provider: ProviderId, model: ModelId }),
			union([
				obj({ kind: lit("bound"), definition: unknown(), revision: str() }),
				obj({ kind: lit("plain"), definition: unknown() }),
			]),
		),
	},
	ticks: { worker: { gives: ["definition"] } },
});
