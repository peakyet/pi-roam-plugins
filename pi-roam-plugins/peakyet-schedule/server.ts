import { join } from "node:path";
import {
	allow,
	type Context,
	type Ctx,
	constant,
	contribute,
	defineFacet,
	deny,
	forbidden,
	type Host,
	invalid,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	type ThingId,
	until,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { admitOwner, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionControl, type SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import {
	currentSend,
	discoverWorkerSchedules,
	preparePermission,
	type WorkerResolve,
	withWorkerSchedule,
} from "./authority.ts";
import { AgentSchedule, Manager, Schedule } from "./own.ts";
import { schedulePlugin } from "./plugin.ts";
import { checkedThread, DeliveryError, Queue, type Scope } from "./queue.ts";
export default defineFacet((host) => {
	let live: { queue: Queue; server: Host<PiRoamPrincipal> } | undefined;
	contribute(host, schedulePlugin.id("clock"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.open(
			async (context) => {
				const q = new Queue(join(runtime.value.dataDir, "peakyet-schedule.sqlite"));
				const server = runtime.value.host;
				live = { queue: q, server };
				const pending = new Set<Promise<void>>();
				const timer = setInterval(() => {
					if (context.abortSignal?.aborted || pending.size >= 4) return;
					const run = q
						.tick(Date.now(), async (job) => {
							const signal = AbortSignal.any([context.abortSignal!, AbortSignal.timeout(60000)]);
							return server.root(
								async (root) => {
									const permission = await preparePermission(job, root);
									if (!currentSend(permission, root)) throw forbidden("Schedule: send denied");
									const control = await root.get(SessionControl, { session: job.session });
									if (!currentSend(permission, root)) throw forbidden("Schedule: access changed");
									let thread: { conversation: ConversationKey; name: string } | undefined;
									if (job.thread) {
										const agentThing = currentSend(permission, root)?.agentThing;
										if (!agentThing) throw forbidden("Schedule: access changed");
										thread = await deliverThread(job.session, job.thread, agentThing, root);
										if (!currentSend(permission, root)) throw forbidden("Schedule: access changed");
									}
									await control.send(
										{
											...(thread === undefined ? {} : { conversation: thread.conversation }),
											author: { kind: "plugin", plugin: schedulePlugin.name, name: "Schedule" },
											text: job.prompt,
											requestId: `${job.id}:${job.at}`,
											whenBusy: "followUp",
										},
										root,
									);
									return thread === undefined ? undefined : `Sent to thread “${thread.name}”`;
								},
								withAbortSignal(signal, context),
							);
						})
						.catch(() => {
							console.error("Schedule: database operation failed");
						})
						.finally(() => pending.delete(run));
					pending.add(run);
				}, 2000);
				return { timer, pending, q };
			},
			async ({ timer, pending, q }) => {
				clearInterval(timer);
				live = undefined;
				await Promise.allSettled(pending);
				q.db.close();
			},
		);
	});
	function current() {
		if (!live) throw new Error("Schedule is starting");
		return live.queue;
	}
	function withAgentScope<T, R = undefined>(
		source: SessionId,
		session: SessionId,
		context: Context,
		use: (q: Queue, scope: Scope, resolved: R) => T,
		resolve?: WorkerResolve<R>,
	) {
		const state = live;
		if (!state) throw forbidden("Schedule is starting.");
		return state.server.root(
			(root) =>
				withWorkerSchedule(
					source,
					session,
					root,
					() => (state === live ? state.queue : undefined),
					use,
					undefined,
					resolve,
				),
			context,
		);
	}
	function scheduledSessions(source: SessionId, context: Context) {
		const state = live;
		if (!state) throw forbidden("Schedule is starting.");
		return state.server.root(
			(root) => discoverWorkerSchedules(source, root, () => (state === live ? state.queue : undefined)),
			context,
		);
	}
	host.serve(
		Manager,
		(_params, principal) => {
			if (principal?.kind !== "person") throw forbidden("Owner required");
			const person = principal.person;
			const list = async () => current().board(person);
			return {
				list,
				clearCompleted: async () => current().clearCompleted(person),
				change: async ({ session, id, action }) => {
					current().change({ person, session }, id, action, Date.now());
					return list();
				},
				edit: async ({ session, id, before, draft }) => {
					current().edit({ person, session }, id, before, draft, Date.now());
					return list();
				},
			};
		},
		{ admit: admitOwner },
	);
	host.serve(
		Schedule,
		({ session }, principal) => {
			if (principal?.kind !== "person") throw forbidden("Owner required");
			const scope = { session, person: principal.person };
			return {
				list: async () => current().list(scope),
				add: async (draft) => current().add(scope, draft, Date.now()),
				change: async ({ id, action }) => current().change(scope, id, action, Date.now()),
				agentAccess: async () => ({ enabled: current().agentOwner(session) === scope.person }),
				setAgentAccess: async ({ enabled }, context) => {
					if (!enabled) {
						context.abortSignal?.throwIfAborted();
						current().revokeAgentAccess(scope);
						return { enabled: false };
					}
					const state = live;
					if (!state) throw new Error("Schedule is starting");
					return state.server.root(async (root) => {
						const previous = state.queue.agentOwner(session);
						const [permission, previousPermission] = await Promise.all([
							preparePermission(scope, root),
							previous && previous !== scope.person
								? preparePermission({ session, person: previous }, root)
								: undefined,
						]);
						root.abortSignal?.throwIfAborted();
						if (state !== live || state.queue.agentOwner(session) !== previous)
							throw forbidden("Schedule: agent access changed; refresh and try again.");
						if (previousPermission && currentSend(previousPermission, root))
							throw forbidden("Schedule: another owner already delegated this session's schedule.");
						if (!currentSend(permission, root)) throw forbidden("Schedule: send denied");
						state.queue.grantAgentAccess(scope);
						return { enabled: true };
					}, context);
				},
			};
		},
		{ admit: admitOwner },
	);
	host.serve(
		AgentSchedule,
		({ session }) => ({
			sessions: (_args, ctx) => scheduledSessions(session, ctx),
			list: ({ target }, ctx) =>
				withAgentScope(session, target ?? session, ctx, (q, scope) => ({ tasks: q.list(scope) })),
			add: ({ target, ...draft }, ctx) => {
				const thread = checkedThread(draft.thread);
				const resolve =
					thread === null
						? undefined
						: async (root: Ctx<PiRoamPrincipal>, at: SessionId, agentThing: ThingId) => {
								await requireThread(root, at, agentThing, thread);
							};
				return withAgentScope(
					session,
					target ?? session,
					ctx,
					(q, scope) => ({ tasks: q.add(scope, { ...draft, thread }, Date.now()) }),
					resolve,
				);
			},
			edit: ({ target, before, draft }, ctx) => {
				const thread = draft.thread === undefined ? undefined : checkedThread(draft.thread);
				const normalized = thread === undefined ? draft : { ...draft, thread };
				const wanted = typeof thread === "string" ? thread : undefined;
				const resolve =
					wanted === undefined
						? undefined
						: async (root: Ctx<PiRoamPrincipal>, at: SessionId, agentThing: ThingId) => {
								await requireThread(root, at, agentThing, wanted);
							};
				return withAgentScope(
					session,
					target ?? session,
					ctx,
					(q, scope) => {
						q.edit(scope, before.id, before, normalized, Date.now());
						return { tasks: q.list(scope) };
					},
					resolve,
				);
			},
			change: ({ target, id, action }, ctx) =>
				withAgentScope(session, target ?? session, ctx, (q, scope) => ({
					tasks: q.change(scope, id, action, Date.now()),
				})),
		}),
		{
			admit: ({ session }, principal) =>
				constant(
					principal.kind === "worker" && principal.session === session
						? allow({})
						: deny("Schedule: only this session's worker may use agent tools."),
				),
		},
	);
});

async function withThreads<T>(
	session: SessionId,
	agentThing: ThingId,
	root: Ctx<PiRoamPrincipal>,
	use: (
		agent: Reference<typeof AgentKind.contract>,
		active: readonly SubagentRow[],
		archived: readonly SubagentRow[],
	) => Promise<T> | T,
): Promise<T> {
	const agent = await root.get(AgentKind.contract, { workspace: session, thing: agentThing });
	try {
		const [active, archived] = await Promise.all([
			until(agent.subagents, (value) => value !== undefined, root),
			until(agent.archivedSubagents, (value) => value !== undefined, root),
		]);
		return await use(agent, active.rows, archived.rows);
	} finally {
		agent.release();
	}
}

// The thread must name a subagent of the target session now (active, or archived and restored when due).
async function requireThread(root: Ctx<PiRoamPrincipal>, session: SessionId, agentThing: ThingId, thread: string) {
	await withThreads(session, agentThing, root, (_agent, active, archived) => {
		if (!active.some((row) => row.name === thread) && !archived.some((row) => row.name === thread))
			throw invalid("args", `Schedule: no subagent named “${thread}” in the target session.`);
	});
}

// Resolves a thread by subagent name like `pi__subagents__tools__send` (active first, else archived) and restores it.
async function deliverThread(
	session: SessionId,
	thread: string,
	agentThing: ThingId,
	root: Ctx<PiRoamPrincipal>,
): Promise<{ conversation: ConversationKey; name: string }> {
	return withThreads(session, agentThing, root, async (agent, active, archived) => {
		const activeRow = active.find((row) => row.name === thread);
		const archivedRow = activeRow === undefined ? archived.find((row) => row.name === thread) : undefined;
		const target = activeRow ?? archivedRow;
		if (target === undefined)
			throw new DeliveryError(
				`Thread “${thread}” is not a subagent of this session. Check the thread and reschedule.`,
			);
		if (archivedRow !== undefined) {
			try {
				const archive = withTicks(agent, "archive");
				if (archive === undefined) throw new Error("no Archive access");
				await archive.archiveAgent({ conversation: target.conversation, archived: false }, root);
			} catch (error) {
				const why = error instanceof Error ? error.message : "the restore was refused";
				throw new DeliveryError(`Thread “${thread}” is archived and could not be restored: ${why}`);
			}
		}
		return { conversation: target.conversation, name: target.name };
	});
}
