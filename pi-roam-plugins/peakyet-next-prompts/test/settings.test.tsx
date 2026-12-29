import assert from "node:assert/strict";
import { it } from "node:test";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useState } from "react";
import { account } from "../personal.ts";
import { defaults } from "../settings.ts";
import { ProjectSwitch, SettingsRows } from "../settings-view.tsx";

const catalog = [
	{
		provider: account,
		name: "Personal",
		models: [{ model: "deepseek-flash", name: "DeepSeek V4.1 Flash", thinkingLevels: ["off", "low"] }],
	},
	{
		provider: "test-endpoint",
		name: "Demo",
		models: [{ model: "a-custom-id", name: "Custom chat", thinkingLevels: ["low"] }],
	},
] as unknown as ProviderRows[];
function Fixture() {
	const [config, set] = useState(defaults);
	return (
		<SettingsRows
			catalog={catalog}
			config={config}
			update={async (patch) => {
				set((prev) => ({ ...prev, ...patch }));
			}}
		/>
	);
}
it("uses the model and history menus independently", async () => {
	const page = await componentPage({ as: "owner" });
	page.render(<Fixture />);
	await page.user.click(await page.screen.findByText("DeepSeek V4.1 Flash · Personal · low"));
	await page.user.click(await page.screen.findByText("Local rules only"));
	await page.screen.findByText(/No extra model call/u);
	await page.user.click(await page.screen.findByText("Last 2 pairs + current"));
	await page.user.click(await page.screen.findByText("Current Q&A"));
	assert.ok(await page.screen.findByText("Local rules only"));
});
it("offers a configured endpoint and the whole conversation independently of the chat model", async () => {
	const page = await componentPage({ as: "owner" });
	page.render(<Fixture />);
	await page.user.click(await page.screen.findByText("DeepSeek V4.1 Flash · Personal · low"));
	await page.user.click(await page.screen.findByText("Custom chat · Demo · low"));
	await page.user.click(await page.screen.findByText("Last 2 pairs + current"));
	await page.user.click(await page.screen.findByText("Whole conversation"));
	await page.screen.findByText(/Full history may cost more/u);
	assert.ok(await page.screen.findByText("Custom chat · Demo · low"));
});

it("lets the configured person turn the named project’s opt-in on and back off", async () => {
	function FixtureProject() {
		const [enabled, set] = useState(false);
		return <ProjectSwitch name="Example project" enabled={enabled} setEnabled={async (next) => set(next)} />;
	}
	const page = await componentPage({ as: "owner" });
	page.render(<FixtureProject />);
	const toggle = await page.screen.findByRole("switch", {
		name: /Analyze thread completions in Example project/u,
		checked: false,
	});
	await page.user.click(toggle);
	const enabled = await page.screen.findByRole("switch", { checked: true });
	await page.user.click(enabled);
	await page.screen.findByRole("switch", { checked: false });
});
