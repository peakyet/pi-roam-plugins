import { join } from "node:path";
import { contribute, defineFacet, forbidden, until, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { admitOwner, callerKey, OwnerAccess, ServerRuntime, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { Manager, Schedule } from "./own.ts";
import { schedulePlugin } from "./plugin.ts";
import { Queue } from "./queue.ts";
export default defineFacet((host) => {
	let queue: Queue | undefined;
	contribute(host, schedulePlugin.id("clock"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.open(
			async (context) => {
				const q = new Queue(join(runtime.value.dataDir, "peakyet-schedule.sqlite"));
				queue = q;
				const pending = new Set<Promise<void>>();
				const timer = setInterval(() => {
					if (context.abortSignal?.aborted || pending.size >= 4) return;
					const run = q
						.tick(Date.now(), async (job) => {
							const signal = AbortSignal.any([context.abortSignal!, AbortSignal.timeout(60000)]);
							await runtime.value.host.root(
								async (root) => {
									const key = callerKey({ kind: "person", person: job.person, name: "" });
									const owner = await root.get(OwnerAccess, { callerKey: key });
									const session = job.session;
									const access = await root.get(SessionAccess, { session, callerKey: key });
									const answer = await until(access.answer, (a) => a !== undefined, root);
									if (!owner.owner.value || !answer?.ticks.includes("send"))
										throw forbidden("Schedule: send denied");
									const control = await root.get(SessionControl, { session });
									if (!owner.owner.value || !access.answer.value?.ticks.includes("send"))
										throw forbidden("Schedule: access changed");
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
				queue = undefined;
				await Promise.allSettled(pending);
				q.db.close();
			},
		);
	});
	function current() {
		if (!queue) throw new Error("Schedule is starting");
		return queue;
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
			};
		},
		{ admit: admitOwner },
	);
});
