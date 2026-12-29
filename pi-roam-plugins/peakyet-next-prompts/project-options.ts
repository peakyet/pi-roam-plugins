import {
	bool,
	type KindName,
	method,
	nullable,
	obj,
	Server,
	SessionId,
	ThingId,
	type ThingListRow,
} from "@earendil-works/pi-roam/v1";
import { extension } from "./plugin.ts";

export const PROJECT_KIND = "benv.projects.project" as KindName;
export const EnabledProject = nullable(ThingId);
export const projectChange = { project: ThingId, enabled: bool() };
export const ProjectOptions = extension.remote("project-options", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { enabledProject: EnabledProject },
	methods: { setEnabled: method(obj(projectChange)) },
	ticks: { edit: { gives: ["setEnabled"] } },
});

/** Projects uses the first thing directly in the session, not a sidebar mark or inherited thing. */
export function firstProject<T extends { readonly thing: string }>(rows: readonly T[]): T | undefined {
	let first: T | undefined;
	for (const row of rows) if (!first || row.thing < first.thing) first = row;
	return first;
}

export function visibleProject(rows: readonly ThingListRow[]) {
	const first = firstProject(rows.filter((row) => row.kind === PROJECT_KIND && row.from === null && !row.hidden));
	return first?.available && first.letIn && !first.blocked && first.ticks.includes("read") ? first : undefined;
}
