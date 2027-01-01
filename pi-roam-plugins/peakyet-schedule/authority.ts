import {
	type Ctx,
	forbidden,
	NO_THING,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	ShareList,
	type ThingId,
	until,
} from "@earendil-works/pi-roam/v1";
import { callerKey, OwnerAccess, People, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import type { Queue, Scope } from "./queue.ts";

const CROSS_ACCESS = "Schedule: cross-session access is only available from the machine owner’s unshared sessions.";
type Root = Ctx<PiRoamPrincipal>;
type CurrentQueue = () => Queue | undefined;
// A service test can pause after Pi has prepared real permission references. The hook cannot provide a decision.
type PreparedHook = (kind: "target" | "local", scope: Scope) => Promise<void>;

export async function preparePermission({ person, session }: Scope, root: Root) {
	const key = callerKey({ kind: "person", person, name: "" });
	const owner = await root.get(OwnerAccess, { callerKey: key });
	const access = await root.get(SessionAccess, { session, callerKey: key });
	await until(access.answer, (answer) => answer !== undefined, root);
	return { owner, access };
}

type Permission = Awaited<ReturnType<typeof preparePermission>>;

function liveReference(reference: { readonly state: { readonly value: { readonly kind: string } } }) {
	return reference.state.value.kind === "live";
}

// Only use the members of live references. Chord can retain their last values once a reference is no longer live.
export function currentSend(permission: Permission, root: Root) {
	root.abortSignal?.throwIfAborted();
	try {
		const { owner, access } = permission;
		if (!liveReference(owner) || !liveReference(access) || !owner.owner.value) return;
		const answer = access.answer.value;
		if (answer?.ticks.includes("send")) return answer;
	} catch {
		// An unreadable member is not authorization, even on a live reference.
	}
}

type Source = {
	readonly scope: Scope;
	readonly permission: Permission;
	readonly agentThing: ThingId;
	readonly rosters: readonly Reference<typeof ShareList>[];
};

async function prepareSource(source: SessionId, root: Root): Promise<Source | undefined> {
	try {
		const { person } = await (await root.get(People, {})).owner({}, root);
		const scope = { person, session: source };
		const permission = await preparePermission(scope, root);
		const agentThing = currentSend(permission, root)?.agentThing;
		if (!agentThing) return;
		const rosters = await Promise.all(
			[NO_THING, agentThing].map(async (thing) => {
				const roster = await root.get(ShareList, { workspace: source, thing });
				// Chord keeps the watch until this root releases the reference; it needs no listener.
				await roster.list.watch(root);
				return roster;
			}),
		);
		return { scope, permission, agentThing, rosters };
	} catch {
		root.abortSignal?.throwIfAborted();
		// If automatic access is unavailable, the independent same-session grant may still be valid.
	}
}

// The server's ShareList follows a fixed World source. Pi ends that source with a failure
// on World shutdown. A bound list getter throws on member failure, even while the reference
// is live and a new watch can return last-good rows. A released/non-live reference, on the
// other hand, can return retained member values, so check both layers synchronously.
export function currentWholeRoster(roster: Reference<typeof ShareList>) {
	try {
		if (!liveReference(roster)) return;
		const { rows, moreAfter } = roster.list.value;
		if (moreAfter === false) return rows;
	} catch {
		// Not loaded or failed: there is no usable roster.
	}
}

function currentSource(source: Source, root: Root) {
	const {
		scope: { person, session },
		permission,
		agentThing,
		rosters,
	} = source;
	if (currentSend(permission, root)?.agentThing !== agentThing) return false;
	return rosters.every((roster) => {
		const rows = currentWholeRoster(roster);
		if (rows === undefined) return false;
		return (
			rows.some((row) => row.owner && row.party.kind === "person" && row.party.person === person) &&
			rows.every(({ party }) =>
				party.kind === "person" ? party.person === person : party.kind === "agent" && party.session === session,
			)
		);
	});
}

function currentQueue(root: Root, lookup: CurrentQueue) {
	root.abortSignal?.throwIfAborted();
	const queue = lookup();
	if (!queue) throw forbidden("Schedule: the queue changed while authorizing this call.");
	return queue;
}

async function prepareTarget(kind: "target" | "local", scope: Scope, root: Root, prepared?: PreparedHook) {
	const permission = await preparePermission(scope, root);
	if (prepared) await prepared(kind, scope);
	return permission;
}

/** Resolves extra data (a thread target) after the worker's access is confirmed, before the final check and write. */
export type WorkerResolve<R> = (root: Ctx<PiRoamPrincipal>, session: SessionId, agentThing: ThingId) => Promise<R>;

// These are the operations, not just approval helpers: no async boundary between the final check and queue access.
export async function withWorkerSchedule<T, R = undefined>(
	source: SessionId,
	target: SessionId,
	root: Root,
	lookup: CurrentQueue,
	use: (queue: Queue, scope: Scope, resolved: R) => T,
	prepared?: PreparedHook,
	resolve?: WorkerResolve<R>,
): Promise<T> {
	const queue = currentQueue(root, lookup);
	const local = source === target ? queue.agentOwner(source) : undefined;
	const cross = await prepareSource(source, root);
	if (cross && currentSource(cross, root)) {
		const scope = { person: cross.scope.person, session: target };
		const permission = source === target ? cross.permission : await prepareTarget("target", scope, root, prepared);
		let current = currentQueue(root, lookup);
		if (currentSource(cross, root)) {
			if (!currentSend(permission, root))
				throw forbidden("Schedule: the machine owner cannot send to the target session.");
			let resolved = undefined as R;
			if (resolve !== undefined) {
				const agentThing = currentSend(permission, root)?.agentThing;
				if (!agentThing) throw forbidden("Schedule: access changed.");
				resolved = await resolve(root, target, agentThing);
				current = currentQueue(root, lookup);
				if (!currentSource(cross, root)) throw forbidden(CROSS_ACCESS);
				if (!currentSend(permission, root)) throw forbidden("Schedule: access changed.");
			}
			return use(current, scope, resolved);
		}
	}
	if (local) {
		const scope = { person: local, session: source };
		const permission = await prepareTarget("local", scope, root, prepared);
		let current = currentQueue(root, lookup);
		if (currentSend(permission, root) && current.agentOwner(source) === local) {
			let resolved = undefined as R;
			if (resolve !== undefined) {
				const agentThing = currentSend(permission, root)?.agentThing;
				if (!agentThing) throw forbidden("Schedule: access changed.");
				resolved = await resolve(root, source, agentThing);
				current = currentQueue(root, lookup);
				if (!currentSend(permission, root) || current.agentOwner(source) !== local) {
					root.abortSignal?.throwIfAborted();
					throw forbidden(
						"Schedule: an owner must enable local Agent access and be able to send to this session.",
					);
				}
			}
			return use(current, scope, resolved);
		}
	}
	root.abortSignal?.throwIfAborted();
	throw forbidden(
		source === target
			? "Schedule: an owner must enable local Agent access and be able to send to this session."
			: CROSS_ACCESS,
	);
}

export async function discoverWorkerSchedules(
	source: SessionId,
	root: Root,
	lookup: CurrentQueue,
	prepared?: PreparedHook,
) {
	const cross = await prepareSource(source, root);
	const queue = currentQueue(root, lookup);
	if (!cross || !currentSource(cross, root)) throw forbidden(CROSS_ACCESS);
	const sessions = queue.scheduledSessions(cross.scope.person);
	const permissions = await Promise.all(
		sessions.map((session) =>
			session === source
				? cross.permission
				: prepareTarget("target", { person: cross.scope.person, session }, root, prepared),
		),
	);
	currentQueue(root, lookup);
	if (!currentSource(cross, root)) throw forbidden(CROSS_ACCESS);
	return { sessions: sessions.filter((_, i) => currentSend(permissions[i]!, root) !== undefined) };
}
