import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import {
	createHost,
	BACKGROUND_CONTEXT as ctx,
	defineFacet,
	type Host,
	openStore,
	type PiRoamPrincipal,
	Session,
	type SessionId,
	sqliteBackend,
	until,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { SavedHighlights } from "../contract.ts";
import { HighlightStore, serveHighlights } from "../highlight-store.ts";

const session = "01a2bceb-f1fc-7512-b69e-e5c767565d5b" as SessionId;
const conversation = "1" as ConversationKey;
const first = { session, conversation, key: "a:1" };
async function open(path: string, work: (host: Host<PiRoamPrincipal>) => Promise<void>) {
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
				{ name: "peakyet.next-prompts", facet: defineFacet(serveHighlights) },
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
					await archive.save({ conversation, key: `a:${n}`, positions: { whole: true, indices: [0, n] } }, ctx);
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
					assert.deepEqual(found.positions?.value, { whole: true, indices: [0, n] });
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
