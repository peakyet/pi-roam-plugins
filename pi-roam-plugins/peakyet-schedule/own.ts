import {
	arr,
	bool,
	int,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Server,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { schedulePlugin } from "./plugin.ts";

const fields = {
	prompt: str({ min: 1, max: 8000 }),
	at: int({ min: 1, max: 8640000000000000 }),
	repeat: oneOf("once", "hourly", "daily", "weekly"),
};
export const Draft = obj(fields);
export type Draft = Static<typeof Draft>;
const threadName = str({ min: 1, max: 200 });
const threadChoice = opt(union([threadName, nul()]));
const details = {
	...fields,
	id: str(),
	status: oneOf("active", "paused", "done", "failed", "sending"),
	last: int(),
	result: str(),
	thread: opt(threadName),
};
export const Task = obj(details);
export type Task = Static<typeof Task>;
const taskId = str({ min: 1, max: 64 });
const action = oneOf("pause", "resume", "delete");
const Change = obj({ id: taskId, action });
const sessionTarget = { target: opt(SessionId) };
export const AgentTarget = obj(sessionTarget);
export const ThreadDraft = obj({ ...fields, thread: threadChoice });
export type ThreadDraft = Static<typeof ThreadDraft>;
export const AgentDraft = obj({ ...sessionTarget, ...fields, thread: threadChoice });
export const AgentEdit = obj({ ...sessionTarget, before: Task, draft: ThreadDraft });
export const AgentTaskId = obj({ ...sessionTarget, id: taskId });
const AgentChange = obj({ ...sessionTarget, id: taskId, action });
export const ScheduledSessions = obj({ sessions: arr(SessionId) });
const Access = obj({ enabled: bool() });
export const SessionTasks = obj({ tasks: arr(Task) });
export const Schedule = schedulePlugin.remote("tasks", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		list: method(obj({}), arr(Task)),
		add: method(Draft, arr(Task)),
		change: method(Change, arr(Task)),
		agentAccess: method(obj({}), Access),
		setAgentAccess: method(Access, Access),
	},
});
const Card = obj({ ...details, session: SessionId });
export type Card = Static<typeof Card>;
const target = { session: SessionId, id: str({ min: 1, max: 64 }) };
export const Manager = schedulePlugin.remote("manager", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		list: method(obj({}), arr(Card)),
		clearCompleted: method(obj({}), arr(Card)),
		change: method(obj({ ...target, action: oneOf("pause", "resume", "delete") }), arr(Card)),
		edit: method(obj({ ...target, before: Task, draft: Draft }), arr(Card)),
	},
});

// The server authenticates the source worker independently from the requested target.
export const AgentSchedule = schedulePlugin.remote("agent-tasks", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		sessions: method(obj({}), ScheduledSessions),
		list: method(AgentTarget, SessionTasks),
		add: method(AgentDraft, SessionTasks),
		edit: method(AgentEdit, SessionTasks),
		change: method(AgentChange, SessionTasks),
	},
});
