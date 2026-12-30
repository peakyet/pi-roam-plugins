import { method, obj, oneOf, opt, Server, type Static, str, union } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { account } from "./personal.ts";
import { extension } from "./plugin.ts";

// Keep provider identity, not a label: two accounts can offer the same model ID.
export const Model = union([
	oneOf("conversation", "local"),
	obj({ provider: str({ min: 1, max: 200 }), id: str({ min: 1, max: 200 }) }),
]);
export const ALL = -2;
export const ANSWER_ONLY = -1;
export const History = oneOf(ALL, ANSWER_ONLY, 0, 2, 4, 8);
export const Config = obj({ model: Model, history: History });
export type Config = Static<typeof Config>;
export const defaults: Config = { model: { provider: account, id: "deepseek-flash" }, history: 2 };
export const Change = obj({ model: opt(Model), history: opt(History) });
export const Options = extension.remote("options", {
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { config: Config },
	methods: { update: method(Change) },
	ticks: { edit: { gives: ["update"] } },
});
export function target(model: Config["model"], chat: ModelChoice | null) {
	if (model === "local") return;
	if (model === "conversation") return chat ? { provider: chat.provider, id: chat.model } : undefined;
	return model;
}
export function modelKey(model: Config["model"]) {
	return typeof model === "string" ? model : JSON.stringify([model.provider, model.id]);
}
