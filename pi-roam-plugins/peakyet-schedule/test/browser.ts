// Roam 1.12 treats its built-in contracts as outside the plugin if the test host
// lives under the plugin's own node_modules. Stage the source beside the host.
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = mkdtempSync(join(tmpdir(), "schedule-page-"));
try {
	const cwd = join(root, "schedule");
	symlinkSync(resolve("node_modules"), join(root, "node_modules"), "junction");
	for (const file of [
		"plugin.json",
		"package.json",
		"plugin.ts",
		"own.ts",
		"queue.ts",
		"server.ts",
		"web.tsx",
		"board.tsx",
		"create.tsx",
		"schedule.module.css",
		"README.md",
		"test",
	])
		cpSync(file, join(cwd, file), { recursive: true });
	const result = spawnSync(
		process.execPath,
		[
			"--disable-warning=ExperimentalWarning",
			"--import",
			"@earendil-works/pi-roam/v1/testing/register",
			"--test",
			"--test-timeout=18000",
			"--test-force-exit",
			"test/*.test.tsx",
		],
		{ cwd, stdio: "inherit" },
	);
	if (result.error) throw result.error;
	process.exitCode = result.status ?? 1;
} finally {
	rmSync(root, { recursive: true, force: true });
}
