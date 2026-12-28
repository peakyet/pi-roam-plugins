import {
	and,
	eq,
	type FacetHost,
	json,
	method,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	str,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { admitBySessionAccess } from "@earendil-works/pi-roam/v1/worker";
import { MarkKey, Positions, SavedHighlights } from "./contract.ts";
import { extension } from "./plugin.ts";

// The worker has a separate store for each session. Only worker code can write.
const Rows = extension.table("answer-highlights", {
	version: 1,
	columns: { conversation: str<ConversationKey>(), key: str(), positions: json(Positions, { version: 1 }) },
	key: ["conversation", "key"],
});
export const HighlightStore = extension.local("highlight-store", {
	version: 1,
	params: {},
	members: {
		marks: queries(Positions, { answer: obj(MarkKey) }),
		save: method(obj({ ...MarkKey, positions: Positions })),
	},
});
export function serveHighlights(host: FacetHost<PiRoamPrincipal>) {
	host.serve(HighlightStore, (_params, self) => {
		const table = self.table(Rows);
		return {
			marks: self.queries(
				table,
				{ reads: ["positions"], map: (row) => row.positions },
				{
					answer: ({ conversation, key }) =>
						query(Rows).where((row) => and(eq(row.conversation, conversation), eq(row.key, key))),
				},
			),
			save: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(table, row);
					return null;
				}, ctx),
		};
	});
	host.serve(
		SavedHighlights,
		({ conversation, key }, _principal, _admitted, self) => {
			const store = self.get(HighlightStore, {});
			return {
				positions: () => {
					const saved = self.liveQuery(store.marks.answer, { conversation, key }, { first: 1 });
					return self.derive([saved], ([{ rows }]) => rows[0] ?? null);
				},
			};
		},
		{ admit: admitBySessionAccess(SavedHighlights) },
	);
}
