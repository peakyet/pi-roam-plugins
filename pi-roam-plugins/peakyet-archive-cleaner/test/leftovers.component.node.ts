// What the leftovers component test does in the test's process: places leftovers in the case's own server's This
// device folders (its home is a temporary folder), reads what is there, and tidies up after itself.
import { mkdir, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { envPathsOn } from "@earendil-works/pi-roam/v1/server";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";

/** How old a placed leftover folder is made: well past the grace period, so a scan counts it. */
const AGE_MS = 10 * 60_000;

/** One file a placed folder holds: its name and its bytes. */
type PlacedFile = { readonly name: string; readonly bytes: number };

/** This device's uploads folder and scratch root on the case's server. */
function roots(): { readonly uploads: string; readonly scratch: string } {
	const uploads = envPathsOn(process.platform, {}, caseServer().home).uploads;
	return { uploads, scratch: join(uploads, "..", "scratch") };
}

/** Folder `id` of `kind` with `files`, its mtime `AGE_MS` ago (past the grace period a scan waits out). */
export async function placeLeftover(
	kind: "uploads" | "scratch",
	id: string,
	files: readonly PlacedFile[],
): Promise<void> {
	const folder = join(roots()[kind], id);
	await mkdir(folder, { recursive: true });
	for (const file of files) await writeFile(join(folder, file.name), Buffer.alloc(file.bytes));
	const at = new Date(Date.now() - AGE_MS);
	await utimes(folder, at, at);
}

/** The folders in both roots now, by kind, each sorted (a root not there: none). */
export async function listRoots(): Promise<{ readonly uploads: string[]; readonly scratch: string[] }> {
	const at = roots();
	const names = async (root: string) => {
		try {
			return (await readdir(root)).sort();
		} catch {
			return [];
		}
	};
	return { uploads: await names(at.uploads), scratch: await names(at.scratch) };
}

/** Removes both roots with everything placed: the case's server finds its This device as it started. */
export async function clearLeftovers(): Promise<void> {
	const at = roots();
	await rm(at.uploads, { recursive: true, force: true });
	await rm(at.scratch, { recursive: true, force: true });
}
