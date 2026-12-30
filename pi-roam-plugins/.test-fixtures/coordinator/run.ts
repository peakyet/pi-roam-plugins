// Test with an existing Coordinator package without installing it into the user's Pi or editing the real preview root.
import { spawnSync } from "node:child_process";
import {
	cpSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const fixtures = fileURLToPath(new URL("./", import.meta.url));
const plugins = fileURLToPath(new URL("../../", import.meta.url));
const coordinator = process.env.COORDINATOR_DIR;
if (!coordinator)
	throw new Error(
		"Set COORDINATOR_DIR to the source directory of an installed Coordinator 0.2.x package.",
	);
const manifest = JSON.parse(
	readFileSync(join(coordinator, "plugin.json"), "utf8"),
);
if (manifest.name !== "badlogic.coordinator")
	throw new Error("COORDINATOR_DIR does not contain the Coordinator plugin.");
const deps = realpathSync(
	join(plugins, "peakyet-reading-lens", "node_modules"),
);
const temp = mkdtempSync(join(tmpdir(), "peakyet-coordinator-tests-"));
const names = [
	"peakyet-archive-cleaner",
	"peakyet-live-page",
	"peakyet-next-prompts",
	"peakyet-reading-lens",
	"peakyet-schedule",
];
function copySources(from: string, to: string) {
	mkdirSync(to, { recursive: true });
	for (const entry of readdirSync(from, { withFileTypes: true }))
		if (
			entry.isFile() &&
			/\.(ts|tsx|css|json|md)$/u.test(entry.name) &&
			entry.name !== "package-lock.json"
		)
			cpSync(join(from, entry.name), join(to, entry.name));
}
try {
	for (const name of names) copySources(join(plugins, name), join(temp, name));
	copySources(coordinator, join(temp, "coordinator"));
	symlinkSync(deps, join(temp, "node_modules"), "junction");
	// A plugin's npm dependency has to be installed under that plugin's own package root for its web facet to build.
	copySources(
		join(plugins, "peakyet-next-prompts"),
		join(temp, "peakyet-reading-lens", "node_modules", "peakyet-next-prompts"),
	);
	const previews = join(temp, "fixtures");
	mkdirSync(previews);
	cpSync(join(fixtures, "preview.html"), join(previews, "preview.html"));
	const own = join(temp, "peakyet-live-page", "own.ts");
	const source = readFileSync(own, "utf8");
	const testRoot = source.replace(
		/^export const PROJECT_ROOT = .+;$/mu,
		`export const PROJECT_ROOT = ${JSON.stringify(previews)};`,
	);
	if (testRoot === source)
		throw new Error("Can’t set the isolated preview root for the test.");
	writeFileSync(own, testRoot);
	const spec = "coordinator-workflows.test.tsx";
	cpSync(join(fixtures, spec), join(temp, spec));
	const result = spawnSync(
		process.execPath,
		[
			"--disable-warning=ExperimentalWarning",
			"--import",
			"@earendil-works/pi-roam/v1/testing/register",
			"--test",
			"--test-timeout=120000",
			"--test-force-exit",
			spec,
		],
		{
			cwd: temp,
			env: {
				...process.env,
				PI_ROAM_CASE_MS: process.env.PI_ROAM_CASE_MS ?? "20000",
			},
			stdio: "inherit",
		},
	);
	if (result.error) throw result.error;
	process.exitCode = result.status ?? 1;
} finally {
	rmSync(temp, { recursive: true, force: true });
}
