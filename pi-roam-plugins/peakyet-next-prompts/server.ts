import {
	allow,
	constant,
	defineFacet,
	deny,
	eq,
	evolveTable,
	json,
	method,
	obj,
	oneOf,
	query,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { account, person } from "./personal.ts";
import { extension } from "./plugin.ts";
import { Change, Config, defaults, Options } from "./settings.ts";

// The only persisted plugin data are the two controls. Workers get read access only.
const legacy = obj({ model: oneOf("flash", "pro", "conversation", "local"), history: oneOf(-1, 0, 2, 4, 8) });
export const original = extension.table("settings", {
	version: 1,
	columns: { key: str(), config: json(legacy, { version: 1 }) },
	key: ["key"],
});
const rows = evolveTable(original, (t) =>
	t.json(
		"config",
		json(Config, {
			version: 2,
			migrate: (value) => {
				const old = value as Static<typeof legacy>;
				return {
					history: old.history,
					model:
						old.model === "flash" || old.model === "pro"
							? { provider: account, id: old.model === "flash" ? "deepseek-flash" : "deepseek-v4-pro" }
							: old.model,
				};
			},
		}),
	),
);
export const Store = extension.local("settings-store", {
	version: 2,
	params: {},
	members: { config: Config, update: method(Change) },
});
const key = "main";
export default defineFacet((host) => {
	host.serve(Store, (_params, self) => {
		const table = self.table(rows);
		const selected = self.query(
			table,
			query(rows).where((row) => eq(row.key, key)),
			1,
		);
		return {
			config: self.derive([selected], ([current]) => current[0]?.config ?? defaults),
			update: (change, ctx) =>
				self.tx(async (tx) => {
					const before = (await tx.get(table, { key }))?.config ?? defaults;
					tx.put(table, {
						key,
						config: { model: change.model ?? before.model, history: change.history ?? before.history },
					});
					return null;
				}, ctx),
		};
	});
	host.serve(
		Options,
		(_params, _principal, _admitted, self) => {
			const store = self.get(Store, {});
			return { config: store.config, update: (patch, ctx) => store.update(patch, ctx) };
		},
		{
			admit: (_params, principal) => {
				if (principal.kind === "worker") return constant(allow({ granted: [] }));
				if (principal.kind === "person" && principal.person === person)
					return constant(allow({ granted: ["edit"] }));
				return constant(deny("Only the configured account may edit the conversation helper."));
			},
		},
	);
});
