import { cpSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const source = fileURLToPath(new URL("../", import.meta.url));

// Give the fixture its own root. Test files need the dev dependencies; a production build can omit them.
export function stage({ nodeModules = true }: { nodeModules?: boolean } = {}) {
	const root = mkdtempSync(join(tmpdir(), "schedule-test-"));
	const cwd = join(root, "schedule");
	const close = () => rmSync(root, { recursive: true, force: true });
	try {
		if (nodeModules) symlinkSync(join(source, "node_modules"), join(root, "node_modules"), "junction");
		for (const file of [
			"plugin.json",
			"package.json",
			"plugin.ts",
			"own.ts",
			"queue.ts",
			"server.ts",
			"authority.ts",
			"worker.ts",
			"web.tsx",
			"board.tsx",
			"session.tsx",
			"task-row.tsx",
			"create.tsx",
			"destinations.ts",
			"schedule.module.css",
			"README.md",
			"test",
		])
			cpSync(join(source, file), join(cwd, file), { recursive: true });
		return { cwd, close };
	} catch (error) {
		close();
		throw error;
	}
}
