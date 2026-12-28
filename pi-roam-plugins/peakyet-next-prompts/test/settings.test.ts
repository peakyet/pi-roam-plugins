import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT, type PersonId, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { testPlugin } from "@earendil-works/pi-roam/v1/testing";
import { person } from "../personal.ts";
import { ALL, defaults, Options } from "../settings.ts";

it("saves settings between connections and gives workers read-only access", async () => {
	const server = await testPlugin(process.cwd(), { kind: "server" }, BACKGROUND_CONTEXT);
	try {
		const principal = { kind: "person" as const, person: person as PersonId, name: "Test" };
		await server.root(
			async (ctx) => {
				const ref = await ctx.get(Options, {});
				assert.deepEqual(ref.config.value.model, defaults.model);
				assert.equal(ref.config.value.history, 2);
				await ref.update?.({ history: ALL }, ctx);
				await ref.update?.({ model: { provider: "other-provider", id: "custom-model" } }, ctx);
				await until(
					ref.config,
					(v) =>
						typeof v.model === "object" &&
						v.model.provider === "other-provider" &&
						v.model.id === "custom-model" &&
						v.history === ALL,
					ctx,
				);
				await ref.update?.({ history: 4 }, ctx);
				await ref.update?.({ model: "local" }, ctx);
				await until(ref.config, (v) => v.model === "local" && v.history === 4, ctx);
			},
			BACKGROUND_CONTEXT,
			{ principal },
		);
		await server.root(
			async (ctx) => {
				const ref = await ctx.get(Options, {});
				assert.equal(ref.config.value.model, "local");
				assert.equal(ref.config.value.history, 4);
				assert.equal(ref.update, undefined);
			},
			BACKGROUND_CONTEXT,
			{ principal: { kind: "worker", session: "01a2bceb-f1fc-7512-b69e-e5c767565d5b" as SessionId } },
		);
		assert.equal(server.errors.length, 0);
	} finally {
		await server.close(BACKGROUND_CONTEXT);
	}
});
