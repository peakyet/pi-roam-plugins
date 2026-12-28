// The archive cleaner on the server: `Leftovers`, the folders deleted sessions leave on This device — its uploads folder
// (`<Pi's uploads>/<workspace>`) and scratch root (`<Pi's uploads>/../scratch/<session>`) — served for the Pi's owners
// only (`admitOwner`). Everything it reads and removes lies in those two roots of the machine the server runs on, placed
// as Pi's own machine paths put them (`envPathsOn` on This device's home); it never names another machine, nor a path
// of a user's.

// roam-test: keeps no state

import { realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { type Ctx, defineFacet, type PiRoamPrincipal, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	admitOwner,
	envPathsOn,
	NodeExecutionEnv,
	ServerRuntime,
	WorkspaceKindOf,
} from "@earendil-works/pi-roam/v1/server";
import { cleanLeftovers, type LeftoverRoots, scanLeftovers } from "./leftovers.ts";
import { Leftovers } from "./own.ts";

export default defineFacet((host) => {
	host.serve(
		Leftovers,
		(_params, _principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			/** Whether a workspace with this id exists now (archived ones still do, so their folders stay). */
			const live = async (ctx: Ctx<PiRoamPrincipal>, id: string) =>
				(await ctx.get(WorkspaceKindOf, { workspace: id as WorkspaceId })).kind.value !== null;
			/** This device's file system, and the two roots leftovers live in, placed as its own Pi folders are. */
			const here = async (): Promise<{ env: NodeExecutionEnv; roots: LeftoverRoots }> => {
				const home = runtime.value.home;
				// As This device's connector reads its folders (`deviceUploads`): the system's variables count for the
				// account's own home only; a server given another home (a test's) gets that home's folders.
				const profile = process.platform === "win32" ? await realpath(homedir()) : homedir();
				const uploads = envPathsOn(process.platform, home === profile ? process.env : {}, home).uploads;
				// Beside the uploads folder, as the environments plugin's `scratchRootOf` puts it: `<uploads>/../scratch`.
				const scratch = join(uploads, "..", "scratch");
				return { env: new NodeExecutionEnv({ cwd: "/" }), roots: { uploads, scratch } };
			};
			return {
				scan: async (_args, ctx) => {
					const at = await here();
					try {
						return await scanLeftovers(at.env, at.roots, (id) => live(ctx, id), ctx);
					} finally {
						await at.env.cleanup(ctx);
					}
				},
				clean: async (_args, ctx) => {
					const at = await here();
					try {
						return await cleanLeftovers(at.env, at.roots, (id) => live(ctx, id), ctx);
					} finally {
						await at.env.cleanup(ctx);
					}
				},
			};
		},
		{ admit: admitOwner },
	);
});
