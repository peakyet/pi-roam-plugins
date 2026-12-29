import assert from "node:assert/strict";
import { it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Facet,
	openStore,
	type PersonId,
	type PiRoamPrincipal,
	Server,
	type SessionId,
	sqliteBackend,
	type ThingId,
	type ThingListRow,
	ThingsList,
	until,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { person } from "../personal.ts";
import { PROJECT_KIND, ProjectOptions } from "../project-options.ts";
import server from "../server.ts";

it("starts off, saves only the current project as the configured person, and scopes read access to its worker", async () => {
	const session = uuidv7() as SessionId;
	const other = uuidv7() as SessionId;
	const project = uuidv7() as ThingId;
	const foreign = uuidv7() as ThingId;
	const configured = { kind: "person", person: person as PersonId, name: "Configured account" } as const;
	const unrelated = { ...configured, person: uuidv7() as PersonId };
	const projectRow = {
		thing: project,
		name: "Example",
		kind: PROJECT_KIND,
		implements: "",
		view: null,
		from: null,
		level: 1,
		hidden: false,
		available: true,
		letIn: true,
		fixed: false,
		kept: null,
		blocked: null,
		shares: true,
		ticks: ["read"],
		places: true,
	} as ThingListRow;
	// Stand in for Pi's authorized ThingsList; the Next Prompts store and contracts below are real.
	const things: Facet<PiRoamPrincipal> = defineFacet((host) => {
		host.serve(
			ThingsList,
			({ workspace, kind, from }, principal) => {
				assert.deepEqual(principal, configured, "validation runs as the caller, not the server");
				assert.equal(kind, PROJECT_KIND);
				assert.equal(from, "here");
				return { list: constant({ rows: workspace === session ? [projectRow] : [], moreAfter: false }) };
			},
			{ admit: () => constant(allow({ granted: [] })) },
		);
	});
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (e) => assert.fail(e.kind),
	});
	try {
		await host.load(
			[
				{ name: "peakyet.next-prompts", facet: server },
				{ name: "pi.things", facet: things },
			],
			context,
		);
		await host.root(
			async (ctx) => {
				const here = await ctx.get(ProjectOptions, { session });
				const there = await ctx.get(ProjectOptions, { session: other });
				assert.equal(here.enabledProject.value, null);
				assert.equal(there.enabledProject.value, null);
				assert.ok(here.setEnabled && there.setEnabled);
				await assert.rejects(here.setEnabled({ project: foreign, enabled: true }, ctx));
				await assert.rejects(there.setEnabled({ project, enabled: true }, ctx));
				await here.setEnabled({ project, enabled: true }, ctx);
				await until(here.enabledProject, (value) => value === project, ctx);
				assert.equal(there.enabledProject.value, null);
			},
			context,
			{ principal: configured },
		);
		await host.root(
			async (ctx) => {
				const ref = await ctx.get(ProjectOptions, { session });
				assert.equal(ref.enabledProject.value, project);
				assert.equal(ref.setEnabled, undefined);
			},
			context,
			{ principal: { kind: "worker", session } },
		);
		for (const principal of [unrelated, { kind: "worker", session: other } as const]) {
			await assert.rejects(host.root((ctx) => ctx.get(ProjectOptions, { session }), context, { principal }));
		}
		await host.root(
			async (ctx) => {
				const ref = await ctx.get(ProjectOptions, { session });
				assert.ok(ref.setEnabled);
				await ref.setEnabled({ project: foreign, enabled: false }, ctx);
				assert.equal(ref.enabledProject.value, project);
				await ref.setEnabled({ project, enabled: false }, ctx);
				await until(ref.enabledProject, (value) => value === null, ctx);
			},
			context,
			{ principal: configured },
		);
	} finally {
		await host.close(context);
		await store.close(context);
	}
});
