import assert from "node:assert/strict";
import { it } from "node:test";
import { calculateCost, loadProvider, type Usage } from "@earendil-works/pi-roam/v1/worker";
import { fitCurrent } from "../history.ts";
import { completionBudget, sourceLabel } from "../inference.ts";

it("reserves space for reasoning in Flash without inflating non-reasoning calls", async () => {
	const provider = await loadProvider("deepseek");
	const model = provider?.getModels().find((m) => m.id === "deepseek-flash");
	assert.ok(model);
	const budget = completionBudget(model);
	assert.deepEqual(budget, { effort: "low", maxTokens: 3072 });
	assert.deepEqual(completionBudget({ ...model, reasoning: false }), { effort: "off", maxTokens: 1024 });
	assert.equal(completionBudget({ ...model, maxTokens: 512 }).maxTokens, 512);
	const pair = { q: "How?", a: ["Try this."] };
	assert.equal(
		fitCurrent(pair, 9000, "", 1024).remaining - fitCurrent(pair, 9000, "", budget.maxTokens).remaining,
		2048,
	);
});

it("shows the shared helper price and percentage for the screenshot, without counting reasoning twice", async () => {
	const provider = await loadProvider("deepseek");
	const model = provider?.getModels().find((m) => m.id === "deepseek-flash");
	assert.ok(model);
	const usage: Usage = {
		input: 5816,
		cacheRead: 256,
		cacheWrite: 0,
		output: 1708,
		reasoning: 1675,
		totalTokens: 7780,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	};
	calculateCost({ ...model, cost: { input: 0.3, output: 1.2, cacheRead: 0.006, cacheWrite: 0 } }, usage);
	assert.equal(sourceLabel(model.name, usage), "DeepSeek V4.1 Flash · ~$0.0038 · 4% cached");
});
it("distinguishes a provider bill, a tiny estimate, missing rates and an actual failure", () => {
	const counts = { input: 0, cacheRead: 0, cacheWrite: 0 };
	assert.equal(sourceLabel("Test", { ...counts, cost: { total: 0.0025, totalFromProvider: true } }), "Test · $0.0025");
	assert.equal(sourceLabel("Test", { ...counts, cost: { total: 0.000012 } }), "Test · <$0.0001");
	assert.equal(
		sourceLabel("Test", { ...counts, cost: { total: 0 } }, "timed out"),
		"Test · Cost unavailable · timed out",
	);
});

it("labels ambiguous zero and sub-percent cache reads without counting writes as hits", () => {
	const label = (cacheRead: number) =>
		sourceLabel("Test", { input: 900 - cacheRead, cacheWrite: 100, cacheRead }, "history trimmed");
	assert.equal(label(0), "Test · Cost unavailable · 0% cached or unreported · history trimmed");
	for (const n of [1, 9]) assert.equal(label(n), "Test · Cost unavailable · <1% cached · history trimmed");
	assert.equal(label(10), "Test · Cost unavailable · 1% cached · history trimmed");
});
