import {
	type Context,
	type FacetSelf,
	PI_WORKSPACE,
	type SessionId,
	ThingsList,
	Translations,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ErrorLine,
	RowHeading,
	RowList,
	SettingsIcon,
	SwitchRow,
	useAction,
	useHeld,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { PreferenceChoice, preferenceSection } from "@earendil-works/pi-roam/v1/web/preferences";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useState } from "react";
import styles from "./chips.module.css";
import { extension } from "./plugin.ts";
import { PROJECT_KIND, ProjectOptions, visibleProject } from "./project-options.ts";
import { ALL, type Config, modelKey, Options } from "./settings.ts";

const messages = extension.messages({ en: { title: "Conversation helper" }, de: { title: "Unterhaltungsassistent" } });
export function registerSettings(self: FacetSelf) {
	self.contribute(Translations, messages.translations);
	preferenceSection(self, {
		name: "conversation-helper",
		title: messages.message("title"),
		icon: SettingsIcon,
		component: Settings,
	});
}
const read = ["config"] as const;
const info = ["info"] as const;
export function modelChoices(catalog: readonly ProviderRows[], current: Config["model"]) {
	const choices = new Map<string, { label: string; value: string; model: Config["model"] }>();
	function add(model: Config["model"], label: string) {
		const value = modelKey(model);
		choices.set(value, { label, value, model });
	}
	for (const provider of catalog) {
		for (const model of provider.models) {
			const effort = model.thinkingLevels.includes("low") ? "low" : (model.thinkingLevels[0] ?? "off");
			const name = model.name || model.model;
			const who = provider.name || provider.providerName;
			add({ provider: provider.provider, id: model.model }, `${name} · ${who} · ${effort}`);
		}
	}
	if (typeof current === "object" && !choices.has(modelKey(current)))
		add(current, `${current.id} · not available here`);
	add("conversation", "Follow chat model");
	add("local", "Local rules only");
	return [...choices.values()];
}
const history = [
	{ value: ALL, label: "Whole conversation" },
	{ value: -1, label: "Answer only" },
	{ value: 0, label: "Current Q&A" },
	{ value: 2, label: "Last 2 pairs + current" },
	{ value: 4, label: "Last 4 pairs + current" },
	{ value: 8, label: "Last 8 pairs + current" },
] as const;
export function Settings() {
	const hold = useHeld(Options, {}, read);
	if (hold.kind === "loading") return null;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind !== "ready" || !hold.held.can.edit)
		return <p>These settings are available to the configured account only.</p>;
	const { config } = hold.held.data;
	const edit = hold.held.can.edit;
	return (
		<div className={styles.settings}>
			<CatalogRows
				config={config}
				update={async (patch, ctx) => {
					await edit.update(patch, ctx);
				}}
			/>
			<ProjectSettings />
		</div>
	);
}

const projectsRead = ["list"] as const;
const projectRead = ["enabledProject"] as const;
function ProjectSettings() {
	// A personal settings sheet can open over Home or several panes. Never guess which of two sessions to change.
	const [session] = useState(() => {
		const sessions = new Set(
			[...document.querySelectorAll<HTMLElement>("[data-coding-session],[data-transcript-session]")]
				.filter((root) => root.getClientRects().length > 0)
				.map(({ dataset }) => dataset.codingSession ?? dataset.transcriptSession)
				.filter(Boolean),
		);
		return sessions.size === 1 ? (sessions.values().next().value as SessionId) : undefined;
	});
	const place = useWorkspace(session, info);
	const workspace = place.kind === "ready" ? place.held.data.info : undefined;
	const things = useHeld(
		ThingsList,
		session && workspace?.present && workspace.kind === SessionWorkspace.name
			? { workspace: session, kind: PROJECT_KIND, from: "here" }
			: undefined,
		projectsRead,
	);
	const project =
		things.kind === "ready" && !things.held.data.list.moreAfter
			? visibleProject(things.held.data.list.rows)
			: undefined;
	const options = useHeld(ProjectOptions, session && project ? { session } : undefined, projectRead);
	return (
		<>
			<RowHeading>Project thread completions</RowHeading>
			{place.kind === "loading" || things.kind === "loading" || options.kind === "loading" ? (
				<output>Loading project settings…</output>
			) : project && options.kind === "ready" && options.held.can.edit ? (
				<ProjectSwitch
					name={workspace?.name ?? project.name}
					enabled={options.held.data.enabledProject === project.thing}
					setEnabled={async (enabled, ctx) => {
						await options.held.can.edit?.setEnabled({ project: project.thing, enabled }, ctx);
					}}
				/>
			) : (
				<p>Open one project session, without other sessions in split panes, to change its opt-in.</p>
			)}
		</>
	);
}

export function ProjectSwitch({
	name,
	enabled,
	setEnabled,
}: {
	name: string;
	enabled: boolean;
	setEnabled(enabled: boolean, ctx: Context): Promise<void>;
}) {
	const action = useAction();
	return (
		<>
			<RowList>
				<SwitchRow
					label={`Analyze thread completions in ${name}`}
					description="Off by default, for this project only. Each eligible reply can make one paid helper request containing only the final main-chat answer. Local rules only still disables requests."
					checked={enabled}
					disabled={action.pending}
					onChange={(next) => void action.run((ctx) => setEnabled(next, ctx))}
				/>
			</RowList>
			{action.error && <ErrorLine text={action.error} />}
		</>
	);
}

type Change = (patch: Partial<Config>, ctx: Context) => Promise<void>;
export function CatalogRows({ config, update }: { config: Config; update: Change }) {
	// Personal settings can be opened over a session or on Home. Include the session's
	// scoped providers as well as the global catalog, with duplicates removed by ID.
	const [session] = useState(() => {
		const root = document.querySelector<HTMLElement>("[data-coding-session],[data-transcript-session]");
		return (root?.dataset.codingSession ?? root?.dataset.transcriptSession) as WorkspaceId | undefined;
	});
	// PI_WORKSPACE is an empty alias accepted by Workspace, not by SessionModels.
	const root = useWorkspace(PI_WORKSPACE, info);
	const pi = root.kind === "ready" && root.held.data.info.present ? root.held.data.info.workspace : undefined;
	const global = useSessionModels(pi, "new");
	const here = useSessionModels(session, "own");
	const catalog = [...(global.kind === "ready" ? global.rows : []), ...(here.kind === "ready" ? here.rows : [])];
	const pending =
		root.kind === "loading" ||
		(pi !== undefined && global.kind === "loading") ||
		(session !== undefined && here.kind === "loading");
	const empty = !catalog.some((p) => p.models.length);
	if (empty && pending) return <output>Loading helper models…</output>;
	const error = [root, global, here].find((r) => r.kind === "failed");
	return (
		<>
			{empty &&
				(error ? (
					<ErrorLine text={error.error} />
				) : (
					<output>
						No chat models are available here. Check your model providers in Global settings or open a session
						with access.
					</output>
				))}
			<SettingsRows config={config} catalog={catalog} update={update} />
		</>
	);
}
export function SettingsRows({
	config,
	update,
	catalog,
}: {
	config: Config;
	update: Change;
	catalog: readonly ProviderRows[];
}) {
	const choices = modelChoices(catalog, config.model);
	return (
		<>
			<RowHeading>Reading Lens &amp; Next Prompts</RowHeading>
			<RowList>
				<PreferenceChoice
					label="Helper model"
					value={modelKey(config.model)}
					options={choices}
					description="All configured chat models available globally or in this session. Applies across your sessions without changing the chat model."
					onPick={async (value, ctx) => {
						const picked = choices.find((c) => c.value === value);
						if (picked) await update({ model: picked.model }, ctx);
					}}
				/>
				<PreferenceChoice
					label="Q&A history"
					value={config.history}
					options={history}
					description="Whole conversation includes your Q&A text from the beginning, up to the helper’s input budget. Shorter windows condense older replies."
					onPick={(history, ctx) => update({ history }, ctx)}
				/>
			</RowList>
			<p>
				{config.model === "local"
					? "Local rules are active. No extra model call is made and history is ignored."
					: `One paid request per eligible reply sends ${config.history === ALL ? "all available Q&A text" : config.history === -1 ? "only the answer" : config.history === 0 ? "the current Q&A" : "the current exchange and recent Q&A"} to ${config.model === "conversation" ? "the chat model’s provider" : "the selected provider"}. Only models permitted in that session can run. If unavailable, local rules take over.`}
			</p>
			{config.model !== "local" && config.history === ALL && (
				<p>
					Full history may cost more and take longer. Cache hits are not guaranteed. When space runs out, the
					newest exchanges take priority. Tool logs, attachments and private reasoning are excluded.
				</p>
			)}
		</>
	);
}
