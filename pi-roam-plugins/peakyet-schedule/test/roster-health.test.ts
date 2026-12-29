import assert from "node:assert/strict";
import { it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type FollowObserver,
	NO_THING,
	ordered,
	type PartyKey,
	type PersonId,
	type PiRoamPrincipal,
	plugin,
	Server,
	ShareList,
	ShareRow,
	type Static,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { currentWholeRoster } from "../authority.ts";

it("reads a same-host ShareList's health before any watch listener sees its failure", async (t) => {
	// The same public contract and fixed ordered attachment as Pi's ShareList. Control the
	// observer so it can report the failure that Pi's World sends when it closes.
	type Row = Static<typeof ShareRow>;
	const owner: Row = {
		partyKey: "person:p" as PartyKey,
		party: { kind: "person", person: "p" as PersonId },
		name: "Owner",
		unnamed: false,
		role: "admin",
		extras: [],
		from: null,
		by: { kind: "system", as: "owner" },
		set: "admin",
		rowHere: true,
		opens: true,
		extrasHere: [],
		owner: true,
		elevation: null,
	};
	const fixture = plugin("peakyet.roster-fixture");
	const Rows = fixture.local("rows", {
		version: 1,
		params: {},
		members: { rows: ordered(ShareRow, { key: ["partyKey"] }) },
	});
	let observer: FollowObserver<Row[]> | undefined;
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		onError: () => {
			/* This fixture intentionally fails an attachment. */
		},
	});
	t.after(() => host.close(context));
	const boot = await host.load(
		[
			{
				name: fixture.name,
				facet: defineFacet((host) => {
					host.serve(Rows, (_params, self) => ({
						rows: self.ordered(async (attached) => {
							observer = attached;
							return {
								value: [owner],
								detach: () => {
									observer = undefined;
								},
							};
						}),
					}));
				}),
			},
			{
				name: "pi.things",
				facet: defineFacet((host) => {
					host.serve(
						ShareList,
						(_params, _principal, _admitted, self) => ({
							list: self.list("rows", self.get(Rows, {}).rows).value,
						}),
						{ admit: () => constant(allow({})) },
					);
				}),
			},
		],
		context,
	);
	assert.deepEqual(boot.failed, []);

	await host.root(async (root) => {
		const params = { workspace: "w" as WorkspaceId, thing: NO_THING };
		const roster = await root.get(ShareList, params);
		assert.equal(roster.state.value.kind, "live");
		assert.equal(currentWholeRoster(roster), undefined, "an unfollowed list has not loaded");
		const earlier = await roster.list.watch(root);
		assert.deepEqual(currentWholeRoster(roster), [owner]);

		const released = await root.get(ShareList, params);
		await released.list.watch(root);
		released.release();
		assert.deepEqual(released.list.value, earlier.value, "a released reference retains the old member value");
		assert.equal(currentWholeRoster(released), undefined);

		let failureDelivered = false;
		earlier.start(async (call) => {
			failureDelivered = call.kind === "failed";
		});
		assert.ok(observer);
		observer.end({ kind: "failed", error: new Error("fixture: World closed") });
		assert.equal(failureDelivered, false, "the listener has not run yet");
		assert.equal(roster.state.value.kind, "live", "an individual list can fail while its reference is live");
		assert.throws(() => roster.list.value, /fixture: World closed/);
		assert.equal(currentWholeRoster(roster), undefined);
		assert.deepEqual(earlier.value.rows, [owner], "the watch retains old rows");

		const fresh = await root.get(ShareList, params);
		const reacquired = await fresh.list.watch(root);
		assert.deepEqual(reacquired.value.rows, [owner], "even a fresh watch can start at the last-good rows");
		assert.equal(currentWholeRoster(fresh), undefined);
	}, context);
});
