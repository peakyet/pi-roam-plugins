import { contribute, defineFacet, obj, type SessionId } from "@earendil-works/pi-roam/v1";
import { chord, defineExtension, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import {
	AgentDraft,
	AgentEdit,
	AgentSchedule,
	AgentTarget,
	AgentTaskId,
	ScheduledSessions,
	SessionTasks,
} from "./own.ts";
import { schedulePlugin } from "./plugin.ts";

export default defineFacet((host) => {
	contribute(host, schedulePlugin.id("agent"), (self) => {
		const session = self.registry(WorkerRuntime).value.session;
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: schedulePlugin.id("agent"),
				namespace: {
					name: "schedule",
					description:
						"List and manage scheduled prompts for a session’s main agent or one of its subagents (threads), in this or other sessions.",
				},
				tools: tools(session),
			}),
		]);
	});
});

const ACCESS =
	" Omit target for this session. The machine owner’s unshared sessions can use a different target if the owner can send there. Use schedule__sessions to discover targets with tasks.";
const TIME =
	" The first run (at) is a future Unix timestamp in milliseconds; repeat is once, hourly, daily, or weekly.";
const THREAD =
	" Pass thread to target one of the session’s subagents by name (as pi__subagents__tools__list shows) instead of its main agent. The subagent must exist in the target session now; an archived one is restored when the prompt is due. Missing, renamed-away or otherwise gone threads fail the task clearly and never fall back to the main agent. Tasks for a thread include thread in list results.";

function tools(session: SessionId) {
	return [
		defineTool({
			name: "schedule__sessions",
			description:
				"Lists session IDs with the machine owner’s tasks where they can send, returning { sessions }. Available from the owner’s unshared sessions.",
			parameters: obj({}),
			structuredOutputSchema: ScheduledSessions,
			replay: "safe",
			execute: async (args, _api, context) =>
				answered(
					await chord(async (ctx) => (await ctx.get(AgentSchedule, { session })).sessions(args, ctx), context),
				),
		}),
		defineTool({
			name: "schedule__list",
			description: `Lists the delegated owner's scheduled prompts in the target session, returning { tasks }. A task’s thread names the subagent it targets instead of the main agent.${ACCESS}`,
			parameters: AgentTarget,
			structuredOutputSchema: SessionTasks,
			replay: "safe",
			execute: async (args, _api, context) =>
				answered(await chord(async (ctx) => (await ctx.get(AgentSchedule, { session })).list(args, ctx), context)),
		}),
		defineTool({
			name: "schedule__add",
			description: `Schedules a prompt for the target session's main agent, or for a subagent when thread is given, and returns { tasks }.${TIME}${THREAD}${ACCESS}`,
			parameters: AgentDraft,
			structuredOutputSchema: SessionTasks,
			execute: async (args, _api, context) =>
				answered(await chord(async (ctx) => (await ctx.get(AgentSchedule, { session })).add(args, ctx), context)),
		}),
		defineTool({
			name: "schedule__edit",
			description: `Replaces the prompt, time, repeat and thread of an active or paused task. Pass its unchanged record (before) from schedule__list and the replacement (draft). In draft, leave thread out to keep the current target, pass thread: null to target the main agent, or a subagent name to target that thread. Returns { tasks }.${TIME}${THREAD}${ACCESS}`,
			parameters: AgentEdit,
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
		parameters: AgentTaskId,
		structuredOutputSchema: SessionTasks,
		execute: async (args, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await ctx.get(AgentSchedule, { session })).change({ ...args, action }, ctx),
					context,
				),
			),
	});
}
