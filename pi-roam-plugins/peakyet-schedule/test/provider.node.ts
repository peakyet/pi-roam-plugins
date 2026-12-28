import { BACKGROUND_CONTEXT, type PersonId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { caseServer, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
export async function provider(workspace: WorkspaceId, person: PersonId) {
	await testModelProvider(
		caseServer(),
		{ workspace, by: { kind: "person", person, name: "Owner" } },
		BACKGROUND_CONTEXT,
	);
}
