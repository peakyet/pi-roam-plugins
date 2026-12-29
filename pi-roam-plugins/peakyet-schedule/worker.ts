import { contribute, defineFacet, obj, type SessionId, str } from "@earendil-works/pi-roam/v1";
import { chord, defineExtension, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { AgentSchedule, Draft, Edit, SessionTasks } from "./own.ts";
import { schedulePlugin } from "./plugin.ts";

export default defineFacet((host) => {
	contribute(host, schedulePlugin.id("agent"), (self) => {
		const session = self.registry(WorkerRuntime).value.session;
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: schedulePlugin.id("agent"),
				namespace: { name: "schedule", description: "List and manage this session's delegated scheduled prompts." },
				tools: tools(session),
			}),
		]);
	});
});

const ACCESS = " Only for this session; an owner must enable Agent access in its Schedule dialog.";
const TIME =
	" The first run (at) is a future Unix timestamp in milliseconds; repeat is once, hourly, daily, or weekly.";

function tools(session: SessionId) {
	return [
		defineTool({
			name: "schedule__list",
			description: `Lists the delegated owner's scheduled prompts in this session, returning { tasks }.${ACCESS}`,
			parameters: obj({}),
			structuredOutputSchema: SessionTasks,
			replay: "safe",
			execute: async (args, _api, context) =>
				answered(await chord(async (ctx) => (await ctx.get(AgentSchedule, { session })).list(args, ctx), context)),
		}),
		defineTool({
			name: "schedule__add",
			description: `Schedules a prompt for this session's main agent and returns { tasks }.${TIME}${ACCESS}`,
			parameters: Draft,
			structuredOutputSchema: SessionTasks,
			execute: async (args, _api, context) =>
				answered(await chord(async (ctx) => (await ctx.get(AgentSchedule, { session })).add(args, ctx), context)),
		}),
		defineTool({
			name: "schedule__edit",
			description: `Replaces the prompt, time and repeat of an active or paused task. Pass its unchanged record (before) from schedule__list and the replacement (draft). Returns { tasks }.${TIME}${ACCESS}`,
			parameters: Edit,
			structuredOutputSchema: SessionTasks,
			execute: async (args, _api, context) =>
				answered(await chord(async (ctx) => (await ctx.get(AgentSchedule, { session })).edit(args, ctx), context)),
		}),
		changeTool(session, "pause"),
		changeTool(session, "resume"),
		changeTool(session, "delete"),
	];
}

function changeTool(session: SessionId, action: "pause" | "resume" | "delete") {
	return defineTool({
		name: `schedule__${action}`,
		description: `Use this to ${action} a scheduled task by id from schedule__list. Returns { tasks }.${ACCESS}`,
		parameters: obj({ id: str({ min: 1, max: 64 }) }),
		structuredOutputSchema: SessionTasks,
		execute: async ({ id }, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await ctx.get(AgentSchedule, { session })).change({ id, action }, ctx),
					context,
				),
			),
	});
}
