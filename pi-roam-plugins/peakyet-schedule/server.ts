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
	type PersonId,
	type PiRoamPrincipal,
	type SessionId,
	until,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { admitOwner, callerKey, OwnerAccess, ServerRuntime, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { AgentSchedule, Manager, Schedule } from "./own.ts";
import { schedulePlugin } from "./plugin.ts";
import { Queue, type Scope } from "./queue.ts";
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
							await server.root(
								async (root) => {
									const allowed = await sendPermission(job, root);
									if (!allowed()) throw forbidden("Schedule: send denied");
									const control = await root.get(SessionControl, { session: job.session });
									if (!allowed()) throw forbidden("Schedule: access changed");
									await control.send(
										{
											author: { kind: "plugin", plugin: schedulePlugin.name, name: "Schedule" },
											text: job.prompt,
											requestId: `${job.id}:${job.at}`,
											whenBusy: "followUp",
										},
										root,
									);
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
	async function withAgentScope<T>(session: SessionId, context: Context, use: (q: Queue, scope: Scope) => T) {
		const state = live;
		const person = state?.queue.agentOwner(session);
		if (!state || !person) throw forbidden("Schedule: an owner must enable Agent access from this session's clock.");
		return state.server.root(async (root) => {
			const scope = { session, person };
			if (!(await sendPermission(scope, root))() || state !== live || state.queue.agentOwner(session) !== person)
				throw forbidden("Schedule: agent access is no longer granted.");
			return use(state.queue, scope);
		}, context);
	}
	host.serve(
		Manager,
		(_params, principal) => {
			if (principal?.kind !== "person") throw forbidden("Owner required");
			const person = principal.person;
			const list = async () => current().board(person);
			return {
				list,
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
						current().revokeAgentAccess(scope);
						return { enabled: false };
					}
					const state = live;
					if (!state) throw new Error("Schedule is starting");
					return state.server.root(async (root) => {
						const previous = state.queue.agentOwner(session);
						if (
							previous &&
							previous !== scope.person &&
							(await sendPermission({ session, person: previous }, root))()
						)
							throw forbidden("Schedule: another owner already delegated this session's schedule.");
						if (!(await sendPermission(scope, root))()) throw forbidden("Schedule: send denied");
						if (state !== live || state.queue.agentOwner(session) !== previous)
							throw forbidden("Schedule: agent access changed; refresh and try again.");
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
			list: (_args, ctx) => withAgentScope(session, ctx, (q, scope) => ({ tasks: q.list(scope) })),
			add: (draft, ctx) => withAgentScope(session, ctx, (q, scope) => ({ tasks: q.add(scope, draft, Date.now()) })),
			edit: ({ before, draft }, ctx) =>
				withAgentScope(session, ctx, (q, scope) => {
					q.edit(scope, before.id, before, draft, Date.now());
					return { tasks: q.list(scope) };
				}),
			change: ({ id, action }, ctx) =>
				withAgentScope(session, ctx, (q, scope) => ({ tasks: q.change(scope, id, action, Date.now()) })),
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

async function sendPermission(
	{ person, session }: { person: PersonId; session: SessionId },
	root: Ctx<PiRoamPrincipal>,
) {
	const key = callerKey({ kind: "person", person, name: "" });
	const owner = await root.get(OwnerAccess, { callerKey: key });
	const access = await root.get(SessionAccess, { session, callerKey: key });
	await until(access.answer, (answer) => answer !== undefined, root);
	return () => owner.owner.value && access.answer.value?.ticks.includes("send");
}
