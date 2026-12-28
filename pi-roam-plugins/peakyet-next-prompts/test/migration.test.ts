import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import {
	createHost,
	BACKGROUND_CONTEXT as ctx,
	defineFacet,
	type Facet,
	type Host,
	method,
	openStore,
	type PiRoamPrincipal,
	Server,
	sqliteBackend,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { account } from "../personal.ts";
import { extension } from "../plugin.ts";
import server, { original, Store } from "../server.ts";

const Old = extension.local("settings-store", { version: 1, params: {}, members: { write: method() } });
const oldFacet = defineFacet((host) => {
	host.serve(Old, (_params, self) => {
		const table = self.table(original);
		return {
			write: (context) =>
				self.tx(async (tx) => {
					tx.put(table, { key: "main", config: { model: "pro", history: 4 } });
					return null;
				}, context),
		};
	});
});
async function run(path: string, facet: Facet<PiRoamPrincipal>, fn: (host: Host<PiRoamPrincipal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), ctx);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (e) => assert.fail(e.kind),
	});
	try {
		await host.load([{ name: "peakyet.next-prompts", facet }], ctx);
		await fn(host);
	} finally {
		await host.close(ctx);
		await store.close(ctx);
	}
}
it("opens settings written by 0.3 without resetting the saved model or Q&A window", async () => {
	const dir = await mkdtemp(join(tmpdir(), "helper-upgrade-"));
	const file = join(dir, "store.db");
	try {
		await run(file, oldFacet, async (h) => {
			const r = await h.get(Old, {}, ctx);
			try {
				await r.write(ctx);
			} finally {
				r.release();
			}
		});
		await run(file, server, async (h) => {
			const r = await h.get(Store, {}, ctx);
			try {
				assert.deepEqual(r.config.value, { model: { provider: account, id: "deepseek-v4-pro" }, history: 4 });
			} finally {
				r.release();
			}
		});
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});
