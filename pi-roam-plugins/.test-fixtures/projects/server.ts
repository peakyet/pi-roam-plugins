import { defineFacet, editor, plugin, viewer } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";

// The page guards use only this public thing kind name, not Projects' private data or UI.
const projects = plugin("benv.projects");
const messages = projects.messages({ en: { read: "Read" } });
const Project = projects.thing("project", {
	version: 1,
	make: { atLeast: editor },
	state: {},
	ticks: { read: { label: messages.message("read"), atLeast: viewer } },
});

export default defineFacet((host) => {
	thingServer(host, Project, { implement: () => ({}) });
});
