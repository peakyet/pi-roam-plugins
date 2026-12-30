import type { KindName, WorkspaceId } from "@earendil-works/pi-roam/v1";

type ParentHold<Move> =
	| { readonly kind: "loading" | "failed" | "unavailable" }
	| {
			readonly kind: "ready";
			readonly held: {
				readonly data: { readonly info: { readonly kind: KindName } };
				readonly can: { readonly move?: Move | undefined };
			};
	  };

/** Pi retains workspaces when their plugin is removed. Leave their sessions for manual review. */
export function archiveJobs<Move>(
	sessions: readonly { readonly workspace: WorkspaceId; readonly parent: WorkspaceId }[],
	parents: readonly WorkspaceId[],
	holds: readonly ParentHold<Move>[],
	registered: Readonly<Record<string, unknown>> | undefined,
) {
	if (!registered) return { jobs: [], blocked: sessions.length };
	const moves = new Map(
		parents.map((parent, index) => {
			const hold = holds[index];
			const move =
				hold?.kind === "ready" && Object.hasOwn(registered, hold.held.data.info.kind)
					? hold.held.can.move
					: undefined;
			return [parent, move];
		}),
	);
	const jobs = sessions.flatMap((row) => {
		const move = moves.get(row.parent);
		return move === undefined ? [] : [{ workspace: row.workspace, move }];
	});
	return { jobs, blocked: sessions.length - jobs.length };
}
