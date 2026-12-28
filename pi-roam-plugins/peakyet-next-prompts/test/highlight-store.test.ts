import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import {
	arr,
	bool,
	createHost,
	BACKGROUND_CONTEXT as ctx,
	defineFacet,
	type Host,
	int,
	json,
	method,
	obj,
	openStore,
	type PiRoamPrincipal,
	Session,
	type SessionId,
	sqliteBackend,
	str,
	until,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { SavedHighlights } from "../contract.ts";
import { HighlightStore, serveHighlights } from "../highlight-store.ts";
import { extension } from "../plugin.ts";

const session = "01a2bceb-f1fc-7512-b69e-e5c767565d5b" as SessionId;
const conversation = "1" as ConversationKey;
const indicesFor = (n: number) => (n === 5 ? [0, 3, 5, 7, 11] : [0, n]);
const first = { session, conversation, key: "a:1" };
async function open(
	path: string,
	work: (host: Host<PiRoamPrincipal>) => Promise<void>,
	facet = defineFacet(serveHighlights),
) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), ctx);
	const host = createHost<PiRoamPrincipal>({
		address: Session({ session }),
		principal: { kind: "worker", session },
		principalKey: callerKey,
		store,
		onError: (e) => assert.fail(e.kind),
	});
	try {
		await host.load(
			[
				{
					name: "pi.worker",
					facet: defineFacet((h) => {
						h.serve(WorkerRuntime, { compose: () => ({ session }) as WorkerRuntime });
					}),
				},
				{ name: "peakyet.next-prompts", facet },
			],
			ctx,
		);
		await work(host);
	} finally {
		await host.close(ctx);
		await store.close(ctx);
	}
}
it("restores the first and latest marks after 25 answers and a session worker restart", async () => {
	const dir = await mkdtemp(join(tmpdir(), "persistent-highlights-"));
	const db = join(dir, "session.sqlite");
	try {
		await open(db, async (host) => {
			const archive = await host.get(HighlightStore, {}, ctx);
			const observed = await host.get(SavedHighlights, first, ctx);
			try {
				assert.equal(observed.positions?.value, null);
				for (let n = 1; n <= 25; n++)
					await archive.save(
						{ conversation, key: `a:${n}`, positions: { whole: true, indices: indicesFor(n) } },
						ctx,
					);
				await until(observed.positions!, (value) => value?.indices[1] === 1, ctx);
			} finally {
				observed.release();
				archive.release();
			}
		});
		await open(db, async (host) => {
			for (const n of [1, 5, 25]) {
				const found = await host.get(SavedHighlights, { ...first, key: `a:${n}` }, ctx);
				try {
					assert.deepEqual(found.positions?.value, { whole: true, indices: indicesFor(n) });
				} finally {
					found.release();
				}
			}
			const other = await host.get(SavedHighlights, { ...first, conversation: "2" as ConversationKey }, ctx);
			try {
				assert.equal(other.positions?.value, null);
			} finally {
				other.release();
			}
		});
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

it("opens a session saved with the old two-highlight limit and keeps its selections", async () => {
	const dir = await mkdtemp(join(tmpdir(), "highlight-bound-"));
	const db = join(dir, "session.sqlite");
	const oldPositions = obj({ whole: bool(), indices: arr(int({ min: 0 }), { max: 2 }) });
	const oldRows = extension.table("answer-highlights", {
		version: 1,
		columns: { conversation: str<ConversationKey>(), key: str(), positions: json(oldPositions, { version: 1 }) },
		key: ["conversation", "key"],
	});
	const oldStore = extension.local("highlight-store", { version: 1, params: {}, members: { seed: method() } });
	const old = defineFacet((h) =>
		h.serve(oldStore, (_p, self) => {
			const table = self.table(oldRows);
			return {
				seed: (context) =>
					self.tx(async (tx) => {
						tx.put(table, { conversation, key: first.key, positions: { whole: true, indices: [1, 4] } });
						return null;
					}, context),
			};
		}),
	);
	try {
		await open(
			db,
			async (host) => {
				const store = await host.get(oldStore, {}, ctx);
				try {
					await store.seed(ctx);
				} finally {
					store.release();
				}
			},
			old,
		);
		await open(db, async (host) => {
			const found = await host.get(SavedHighlights, first, ctx);
			try {
				assert.deepEqual(found.positions?.value?.indices, [1, 4]);
			} finally {
				found.release();
			}
		});
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});
