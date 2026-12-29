import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, WebScripts } from "@earendil-works/pi-roam/v1";
import { testServer } from "@earendil-works/pi-roam/v1/testing";
import { schedulePlugin } from "../plugin.ts";
import { stage } from "./stage.ts";

it("publishes Schedule’s production web facet without plugin-local dev dependencies", async () => {
	const { cwd, close } = stage({ nodeModules: false });
	try {
		const server = await testServer({ plugins: [cwd] }, context);
		try {
			// An unsigned page request invokes the same web surface and facet bundler as Apply.
			// The page can return 200 even if an optional plugin failed to build.
			const origin = `http://127.0.0.1:${server.port}`;
			const page = await fetch(origin);
			assert.equal(page.status, 200);
			await page.arrayBuffer();
			assert.deepEqual(server.errors, []);
			const scripts = await server.host.root(async (root) => {
				const ref = await root.get(WebScripts, {});
				return (await ref.scripts.watch(root)).value;
			}, context);
			assert.equal(scripts.kind, "built");
			const schedule = scripts.set.plugins.find(({ name }) => name === "schedule");
			assert.ok(schedule, `${schedulePlugin.name} should have a published web script`);
			const script = await fetch(new URL(schedule.url, origin));
			assert.equal(script.status, 200);
			assert.ok((await script.arrayBuffer()).byteLength > 0);
		} finally {
			await server.close(context);
		}
	} finally {
		close();
	}
});
