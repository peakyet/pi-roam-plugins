import {
	allow,
	constant,
	defineFacet,
	deny,
	eq,
	evolveTable,
	forbidden,
	json,
	method,
	obj,
	oneOf,
	queries,
	query,
	SessionId,
	type Static,
	str,
	ThingId,
	ThingsList,
} from "@earendil-works/pi-roam/v1";
import { account, person } from "./personal.ts";
import { extension } from "./plugin.ts";
import { PROJECT_KIND, ProjectOptions, projectChange, visibleProject } from "./project-options.ts";
import { Change, Config, defaults, Options } from "./settings.ts";

// Keep the existing model/history row and migration separate from strictly opt-in project settings.
const projectRows = extension.table("project-opt-ins", {
	version: 1,
	columns: { session: SessionId, project: ThingId },
	key: ["session"],
});
const projectSession = { session: SessionId };
const ProjectStore = extension.local("project-store", {
	version: 1,
	params: {},
	members: {
		enabled: queries(ThingId, { at: obj(projectSession) }),
		save: method(obj({ ...projectSession, ...projectChange })),
	},
});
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
	host.serve(ProjectStore, (_params, self) => {
		const table = self.table(projectRows);
		return {
			enabled: self.queries(
				table,
				{ reads: ["project"], map: (row) => row.project },
				{
					at: ({ session }) => query(projectRows).where((row) => eq(row.session, session)),
				},
			),
			save: ({ session, project, enabled }, ctx) =>
				self.tx(async (tx) => {
					if (enabled) tx.put(table, { session, project });
					else if ((await tx.get(table, { session }))?.project === project) tx.delete(table, { session });
					return null;
				}, ctx),
		};
	});
	host.serve(
		ProjectOptions,
		({ session }, _principal, _admitted, self) => {
			const store = self.get(ProjectStore, {});
			const selection = self.liveQuery(store.enabled.at, { session }, { first: 1 });
			return {
				enabledProject: self.derive([selection], ([{ rows }]) => rows[0] ?? null),
				setEnabled: async ({ project, enabled }, ctx) => {
					if (enabled) {
						// Read as the caller; a stale page or forged ID cannot enable a different project.
						const things = await ctx.get(ThingsList, { workspace: session, kind: PROJECT_KIND, from: "here" });
						const watch = await things.list.watch(ctx);
						try {
							if (watch.value.moreAfter || visibleProject(watch.value.rows)?.thing !== project)
								throw forbidden("Only this session’s current project can be enabled.");
						} finally {
							await watch.stop();
						}
					}
					return store.save({ session, project, enabled }, ctx);
				},
			};
		},
		{
			admit: ({ session }, principal) => {
				if (principal.kind === "worker" && principal.session === session) return constant(allow({ granted: [] }));
				if (principal.kind === "person" && principal.person === person)
					return constant(allow({ granted: ["edit"] }));
				return constant(deny("Only the configured account may edit project helper settings."));
			},
		},
	);
});
