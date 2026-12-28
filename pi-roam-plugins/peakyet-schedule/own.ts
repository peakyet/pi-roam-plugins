import { arr, int, method, obj, oneOf, Server, SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import { schedulePlugin } from "./plugin.ts";

const fields = {
	prompt: str({ min: 1, max: 8000 }),
	at: int({ min: 1, max: 8640000000000000 }),
	repeat: oneOf("once", "hourly", "daily", "weekly"),
};
export const Draft = obj(fields);
export type Draft = Static<typeof Draft>;
const details = {
	...fields,
	id: str(),
	status: oneOf("active", "paused", "done", "failed", "sending"),
	last: int(),
	result: str(),
};
const Task = obj(details);
export type Task = Static<typeof Task>;
export const Schedule = schedulePlugin.remote("tasks", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		list: method(obj({}), arr(Task)),
		add: method(Draft, arr(Task)),
		change: method(obj({ id: str({ max: 64 }), action: oneOf("pause", "resume", "delete") }), arr(Task)),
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
		change: method(obj({ ...target, action: oneOf("pause", "resume", "delete") }), arr(Card)),
		edit: method(obj({ ...target, before: Task, draft: Draft }), arr(Card)),
	},
});
