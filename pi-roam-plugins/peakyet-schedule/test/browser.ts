import { spawnSync } from "node:child_process";
import { stage } from "./stage.ts";

const { cwd, close } = stage();
try {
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
	close();
}
