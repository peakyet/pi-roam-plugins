import type { KindName, ViewId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { Apps, useRegistry, useWorkspace } from "@earendil-works/pi-roam/v1/web";

const coordinatorWorkspace = "badlogic.coordinator.workspace" as KindName;
export const coordinatorApp = "badlogic.coordinator.app" as ViewId;
const info = ["info"] as const;

export function useScheduleDestination() {
	const coordinator = useRegistry(Apps)?.byId.has(coordinatorApp) ?? false;
	return (kind: KindName | undefined) => ({
		kind: "app" as const,
		app: coordinator && kind === coordinatorWorkspace ? coordinatorApp : CodingApp,
	});
}

export function useSessionDestination(session: WorkspaceId) {
	const place = useWorkspace(session, info);
	const parent = useWorkspace(place.kind === "ready" ? (place.held.data.info.parent ?? undefined) : undefined, info);
	const destination = useScheduleDestination();
	return place.kind === "loading" ||
		(place.kind === "ready" && place.held.data.info.parent !== null && parent.kind === "loading")
		? undefined
		: destination(parent.kind === "ready" ? parent.held.data.info.kind : undefined);
}
