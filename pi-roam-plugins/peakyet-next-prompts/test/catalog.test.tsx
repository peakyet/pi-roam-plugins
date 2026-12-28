// roam-test: plugins node_modules/@earendil-works/pi-roam/src/api/v1/testing/faux-model-provider
import assert from "node:assert/strict";
import { it } from "node:test";
import type { KindName } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useState } from "react";
import type { Config } from "../settings.ts";
import { CatalogRows } from "../settings-view.tsx";

function FromHome() {
	const [config, set] = useState<Config>({ model: "local", history: 2 });
	return (
		<CatalogRows
			config={config}
			update={async (change) => {
				set((before) => ({ ...before, ...change }));
			}}
		/>
	);
}

it("lists live global chat models even from Home with Local rules only selected", async () => {
	const page = await componentPage({ as: "owner" });
	for (const name of ["Test account", "Second account"])
		await page.things.make({
			kind: "pi.test-model-provider.faux" as KindName,
			workspace: page.pi,
			name,
			input: {},
			by: { kind: "person", person: page.person },
		});
	page.render(<FromHome />);
	await page.screen.findByText(/No extra model call/u);
	await page.user.click(await page.screen.findByText("Local rules only"));
	const thinking = await page.screen.findByText(/faux-thinking · Test account · low/u, {}, { timeout: 2200 });
	assert.ok(page.screen.getByText(/faux-1 · Test account · off/u));
	assert.ok(page.screen.getByText(/faux-1 · Second account · off/u));
	assert.ok(page.screen.getByText(/faux-thinking · Second account · low/u));
	await page.user.click(thinking);
	await page.screen.findByText(/One paid request/u);
});

it("explains an empty provider list and notices new models without reopening settings", async () => {
	const page = await componentPage({ as: "owner" });
	page.render(<FromHome />);
	await page.screen.findByText(/No chat models are available here/u);
	await page.things.make({
		kind: "pi.test-model-provider.faux" as KindName,
		workspace: page.pi,
		name: "Added later",
		input: {},
		by: { kind: "person", person: page.person },
	});
	await page.loaded();
	await page.user.click(await page.screen.findByText("Local rules only"));
	await page.screen.findByText(/faux-1 · Added later · off/u, {}, { timeout: 2200 });
	assert.equal(page.screen.queryByText(/No chat models are available here/u), null);
});
