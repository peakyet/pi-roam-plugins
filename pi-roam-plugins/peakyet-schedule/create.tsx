import { Button, TextArea } from "@earendil-works/elanor-react";
import { type Context, PI_WORKSPACE, type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { THINKING_LEVELS, type ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type useAction, useHost, useRolePlaces, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { firstOffered, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useNearestDefaults, useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ReactNode, useId, useState } from "react";
import { type Draft, Schedule, type Task } from "./own.ts";
import styles from "./schedule.module.css";
import { cadence } from "./task-row.tsx";

const effortLabels: Record<ThinkingLevel, string> = {
	off: "Off",
	minimal: "Minimal",
	low: "Low",
	medium: "Medium",
	high: "High",
	xhigh: "Extra high",
	max: "Maximum",
};
const MAKES = { makes: SessionWorkspace };
export function WorkspacePicker({ value, change }: { value: WorkspaceId; change: (id: WorkspaceId) => void }) {
	const places = useRolePlaces(PI_WORKSPACE, MAKES);
	const rows = places.kind === "ready" ? places.rows : [];
	return (
		<label className={styles.field}>
			Workspace
			<select value={value} onChange={(e) => change(e.target.value as WorkspaceId)}>
				{!rows.some((row) => row.workspace === value) && (
					<option value={value}>{value === PI_WORKSPACE ? "Global" : "Current workspace"}</option>
				)}
				{rows.map((row) => (
					<option key={row.workspace} value={row.workspace}>
						{row.workspace === PI_WORKSPACE
							? "Global"
							: row.path
									.slice(1)
									.map((step) => step.name)
									.join(" › ") || row.name}
					</option>
				))}
			</select>
		</label>
	);
}
export function SavedModel({ session }: { session: SessionId }) {
	const agent = useSessionAgent(session, ["model"]);
	const model = agent.kind === "ready" ? agent.held.data.model : null;
	return model ? (
		<>
			<small>Session model: {model.model}</small>
			<small>Inference effort: {effortLabels[model.thinking]}</small>
		</>
	) : null;
}

// The start composer exposes the workspace but not its model selection. Keep an explicit
// provider/model pair in the scheduler, and never substitute a default if it disappears.
export function useStart(workspace: WorkspaceId) {
	const place = useWorkspace(workspace, []);
	const make = place.kind === "ready" ? place.held.can.make : undefined;
	const nearest = useNearestDefaults(workspace);
	const offered = useSessionModels(workspace, "new");
	const rows = offered.kind === "ready" ? offered.rows : undefined;
	const preset = nearest.kind === "ready" ? nearest.defaults : undefined;
	const [effort, setEffort] = useState<{ workspace: WorkspaceId; level: ThinkingLevel }>();
	const [pick, setPick] = useState<{ workspace: WorkspaceId; id: string }>();
	const options =
		rows?.flatMap((row) =>
			row.models.map((m) => ({
				id: JSON.stringify([row.provider, m.model]),
				name: `${m.name} · ${row.name}`,
				provider: row.provider,
				info: m,
			})),
		) ?? [];
	const choice = pick?.workspace === workspace ? pick.id : undefined;
	const fallback = preset?.model ?? firstOffered(rows);
	const selected =
		choice !== undefined
			? options.find((o) => o.id === choice)
			: options.find((o) => o.provider === fallback?.provider && o.info.model === fallback?.model);
	const levels = selected?.info.reasoning ? selected.info.thinkingLevels : (["off"] as const);
	const requested = effort?.workspace === workspace ? effort.level : (preset?.model?.thinking ?? "medium");
	const thinking =
		levels?.find((level) => THINKING_LEVELS.indexOf(level) >= THINKING_LEVELS.indexOf(requested)) ??
		levels?.at(-1) ??
		"off";
	const ready = !!make && nearest.kind === "ready" && offered.kind === "ready" && !!selected;
	const loading = nearest.kind === "loading" || offered.kind === "loading" || place.kind === "loading";
	const fields = (
		<>
			<label className={styles.field}>
				Session model
				<select
					value={selected?.id ?? ""}
					disabled={!options.length}
					onChange={(e) => setPick({ workspace, id: e.target.value })}
				>
					{!selected && (
						<option value="" disabled>
							{loading ? "Loading models…" : options.length ? "Choose a model" : "No models available"}
						</option>
					)}
					{options.map((o) => (
						<option key={o.id} value={o.id}>
							{o.name}
						</option>
					))}
				</select>
			</label>
			<label className={styles.field}>
				Inference effort
				<select
					value={thinking}
					disabled={!selected || !selected.info.reasoning || !levels?.length}
					onChange={(e) => setEffort({ workspace, level: e.target.value as ThinkingLevel })}
				>
					{(levels?.length ? levels : (["off"] as const)).map((level) => (
						<option key={level} value={level}>
							{effortLabels[level]}
						</option>
					))}
				</select>
			</label>
			{selected && !selected.info.reasoning && (
				<small>This model does not support adjustable inference effort.</small>
			)}
			{!loading && !ready && (
				<small>
					{!make
						? "Cannot create sessions here."
						: !options.length
							? "No models offered here. Check providers or choose another workspace."
							: "Choose an available model."}
				</small>
			)}
			<small>
				Creates a session in the workspace’s default folder using the model above, independently of the chat
				composer.
			</small>
		</>
	);
	async function create(ctx: Context) {
		if (!ready || !make || !selected) throw new Error("Choose an available model.");
		const model = {
			provider: selected.provider,
			model: selected.info.model,
			thinking,
		};
		const made = await make.makeWorkspace(
			{
				kind: SessionWorkspace.name,
				name: "Scheduled task",
				input: { model, ...(preset?.shared === false ? { shared: false } : {}) },
			},
			ctx,
		);
		return sessionOf(made.workspace);
	}
	return { ready, fields, create, workspace };
}

function initialTime() {
	const d = new Date(Date.now() + 3600000);
	return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export function TaskForm({
	start,
	session,
	run,
	pending,
	saved,
	children,
	cancel,
}: {
	start?: ReturnType<typeof useStart> | undefined;
	session?: SessionId | undefined;
	run: ReturnType<typeof useAction>["run"];
	pending: boolean;
	saved: (session: SessionId, tasks: readonly Task[]) => void;
	children?: ReactNode;
	cancel?: () => void;
}) {
	const host = useHost();
	const promptId = useId();
	const [prompt, setPrompt] = useState("");
	const [time, setTime] = useState(initialTime);
	const [repeat, setRepeat] = useState<Draft["repeat"]>("once");
	// If creating a session succeeded but enqueueing failed, retry in that same session.
	const [made, setMade] = useState<SessionId>();
	const target = session ?? made;
	const at = new Date(time).getTime();
	return (
		<form
			onSubmit={async (e) => {
				e.preventDefault();
				e.stopPropagation();
				if (pending || !prompt.trim() || !(at > Date.now())) return;
				const r = await run(async (ctx) => {
					const id = target ?? (await start?.create(ctx));
					if (!id) throw new Error("Choose a session model.");
					if (!target) setMade(id);
					const tasks = await host.root(
						async (root) => (await root.get(Schedule, { session: id })).add({ prompt, at, repeat }, root),
						ctx,
					);
					return { id, tasks };
				});
				if (r.kind === "done") {
					setPrompt("");
					saved(r.value.id, r.value.tasks);
				}
			}}
		>
			<fieldset disabled={pending} className={styles.fields}>
				{!target && children}
				{!target && start?.fields}
				{session && (
					<>
						<SavedModel session={session} />
						<small>
							Uses this conversation’s model and inference effort. Change them in the conversation to affect its
							scheduled tasks.
						</small>
					</>
				)}
				{made && !session && <SavedModel session={made} />}
				<label className={styles.field} htmlFor={promptId}>
					Prompt
					<TextArea
						id={promptId}
						required
						maxLength={8000}
						rows={4}
						placeholder="Summarize the changes in this project since yesterday."
						value={prompt}
						onChange={(e) => setPrompt(e.target.value)}
					/>
				</label>
				<div className={styles.fieldPair}>
					<label className={styles.field}>
						First run
						<input type="datetime-local" required value={time} onChange={(e) => setTime(e.target.value)} />
					</label>
					<label className={styles.field}>
						Repeat
						<select value={repeat} onChange={(e) => setRepeat(e.target.value as Draft["repeat"])}>
							{Object.entries(cadence).map(([key, label]) => (
								<option key={key} value={key}>
									{label}
								</option>
							))}
						</select>
					</label>
				</div>
				<small>
					{Intl.DateTimeFormat().resolvedOptions().timeZone} ·{" "}
					{at > Date.now() ? "Missed runs catch up once." : "Choose a future time."}
				</small>
				<small>New tasks here go to the session’s main agent.</small>
				<div className={styles.actions}>
					<Button
						hierarchy="primary"
						type="submit"
						disabled={(!target && !start?.ready) || !prompt.trim() || !(at > Date.now())}
					>
						Schedule prompt
					</Button>
					{cancel && (
						<Button hierarchy="tertiary" type="button" onClick={cancel}>
							Cancel
						</Button>
					)}
				</div>
			</fieldset>
		</form>
	);
}
