import { Button, Search, TextArea } from "@earendil-works/elanor-react";
import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { usePaneShown } from "@earendil-works/pi-roam/v1/web/layout";
import { useEffect, useId, useRef, useState } from "react";
import { SavedModel, TaskForm, useStart, WorkspacePicker } from "./create.tsx";
import { type Card, type Draft, Manager } from "./own.ts";
import styles from "./schedule.module.css";
import { cadence, FormBlock, lane, lanes, OpenSession, Problem, type TaskAction, TaskRow } from "./task-row.tsx";

function local(ms: number) {
	const d = new Date(ms);
	return new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
}
type Operation = { kind: "edit"; card: Card; draft: Draft } | { kind: TaskAction; card: Card };
const filters = ["All", ...lanes] as const;

export function Board({
	workspace,
	creating,
	create,
}: {
	workspace: WorkspaceId;
	creating: boolean;
	create: (open: boolean) => void;
}) {
	const hold = useHeld(Manager, {}, []);
	const shown = usePaneShown();
	const api = hold.kind === "ready" ? hold.held.plain : undefined;
	const [cards, setCards] = useState<readonly Card[]>();
	const [search, setSearch] = useState("");
	const [filter, setFilter] = useState<(typeof filters)[number]>("All");
	const [created, setCreated] = useState<SessionId>();
	const [editing, setEditing] = useState<Card>();
	const [refresh, setRefresh] = useState(0);
	const { overlap, error: loadError } = useAction();
	const { run, pending, error } = useAction();
	const epoch = useRef(0);
	const heading = useRef<HTMLHeadingElement>(null);
	const add = useRef<HTMLButtonElement>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: Refresh restarts the list poll immediately.
	useEffect(() => {
		if (!api || pending || !shown) return;
		let stopped = false;
		async function load() {
			if (!api) return;
			const seq = ++epoch.current;
			const r = await overlap((ctx) => api.list({}, ctx));
			if (!stopped && seq === epoch.current && r.kind === "done") setCards(r.value);
		}
		void load();
		const timer = setInterval(() => {
			if (!document.hidden) void load();
		}, 15000);
		return () => {
			stopped = true;
			clearInterval(timer);
		};
	}, [api, overlap, pending, refresh, shown]);

	const hasCompleted = cards?.some((card) => card.status === "done") ?? false;
	async function clearCompleted() {
		if (!api || pending || !hasCompleted) return;
		++epoch.current;
		const result = await run((ctx) => api.clearCompleted({}, ctx));
		if (result.kind === "done") {
			setCards(result.value);
			heading.current?.focus();
		}
	}
	async function save(op: Operation) {
		if (!api) return;
		const { session, ...before } = op.card;
		const id = before.id;
		++epoch.current;
		const r = await run((ctx) =>
			op.kind === "edit"
				? api.edit({ session, id, before, draft: op.draft }, ctx)
				: api.change({ session, id, action: op.kind }, ctx),
		);
		if (r.kind === "done") {
			setCards(r.value);
			setCreated(undefined);
			if (op.kind === "edit" || (op.kind === "delete" && editing?.id === id)) setEditing(undefined);
			if (op.kind === "edit" || op.kind === "delete" || filter !== "All") heading.current?.focus();
		}
	}
	function finishCreating() {
		create(false);
		requestAnimationFrame(() => add.current?.focus());
	}

	const problem = (!creating && !editing ? error : undefined) ?? loadError;
	const query = search.trim().toLowerCase();
	const matches = (cards ?? []).filter((task) => `${task.prompt} ${task.thread ?? ""}`.toLowerCase().includes(query));
	const visible = matches
		.filter((task) => filter === "All" || lane[task.status] === filter)
		.sort((a, b) => {
			if (a.status === "done" && b.status === "done") return b.last - a.last;
			if (a.status === "done") return 1;
			if (b.status === "done") return -1;
			return a.at - b.at;
		});
	return (
		<section className={styles.stack} aria-label="Schedule manager">
			<div className={styles.header}>
				<h2 ref={heading} tabIndex={-1}>
					My tasks across sessions{cards ? ` · ${visible.length}` : ""}
				</h2>
				<div className={styles.actions}>
					<Button
						ref={add}
						hierarchy={creating ? "secondary" : "primary"}
						aria-expanded={creating}
						disabled={!api || pending}
						onClick={() => {
							setEditing(undefined);
							setCreated(undefined);
							create(!creating);
						}}
					>
						New task
					</Button>
					<Button hierarchy="tertiary" disabled={!api || pending} onClick={() => setRefresh((n) => n + 1)}>
						Refresh
					</Button>
				</div>
			</div>
			{hold.kind === "failed" && <Problem>{hold.error}</Problem>}
			{hold.kind === "unavailable" && <Problem>Cannot load schedules.</Problem>}
			{problem && <Problem>{problem}</Problem>}
			{api && (
				<>
					{created && (
						<div className={styles.block}>
							<output>
								<strong>Task scheduled</strong>
							</output>
							<SavedModel session={created} />
							<OpenSession session={created}>Open scheduled session</OpenSession>
						</div>
					)}
					{creating && (
						<FormBlock title="New task in a new session">
							{error && <Problem>{error}</Problem>}
							<Create
								workspace={workspace}
								pending={pending}
								run={run}
								cancel={finishCreating}
								saved={(id) => {
									setCreated(id);
									setFilter("All");
									setSearch("");
									setRefresh((n) => n + 1);
									finishCreating();
								}}
							/>
						</FormBlock>
					)}
					<div className={styles.filters}>
						<div className={styles.header}>
							<Search
								rootClassName={styles.search}
								aria-label="Search prompts"
								placeholder="Search tasks…"
								disabled={pending}
								value={search}
								onChange={(event) => {
									setEditing(undefined);
									setSearch(event.target.value);
								}}
							/>
							<Button hierarchy="tertiary" disabled={pending || !hasCompleted} onClick={clearCompleted}>
								Clear completed
							</Button>
						</div>
						<fieldset className={`${styles.actions} ${styles.group}`} aria-label="Filter tasks">
							{filters.map((name) => (
								<Button
									key={name}
									density="compact"
									hierarchy={filter === name ? "secondary" : "tertiary"}
									disabled={pending}
									aria-pressed={filter === name}
									onClick={() => {
										setFilter(name);
										setEditing(undefined);
									}}
								>
									{name === "All" ? "All tasks" : name} ·{" "}
									{matches.filter((task) => name === "All" || lane[task.status] === name).length}
								</Button>
							))}
						</fieldset>
					</div>
					{cards ? (
						!visible.length ? (
							<div className={styles.block}>
								<strong>{!cards.length ? "No schedules yet." : "No matching tasks."}</strong>
								<p>{!cards.length ? "Use New task to schedule a prompt." : "Try another search or filter."}</p>
							</div>
						) : (
							<div className={styles.stack}>
								{visible.map((task) => (
									<div key={task.id} className={styles.stack}>
										<TaskRow
											task={task}
											session={task.session}
											pending={pending}
											change={(kind) => void save({ kind, card: task })}
											{...(!creating
												? {
														edit: () => {
															setCreated(undefined);
															setEditing(task);
														},
													}
												: {})}
										/>
										{editing?.id === task.id && (
											<FormBlock title="Edit task">
												{error && <Problem>{error}</Problem>}
												<Editor
													task={editing}
													pending={pending}
													cancel={() => {
														setEditing(undefined);
														heading.current?.focus();
													}}
													submit={(draft) => void save({ kind: "edit", card: editing, draft })}
												/>
											</FormBlock>
										)}
									</div>
								))}
							</div>
						)
					) : (
						!problem && <output>Loading tasks…</output>
					)}
					<footer className={styles.muted}>
						<p>
							Times are shown in {Intl.DateTimeFormat().resolvedOptions().timeZone}. Tasks refresh every 15
							seconds.
						</p>
						<p>Completed means delivered. Open the session for results.</p>
					</footer>
				</>
			)}
			{hold.kind === "loading" && <output>Loading tasks…</output>}
		</section>
	);
}

function Editor({
	task,
	cancel,
	submit,
	pending,
}: {
	task: Card;
	cancel: () => void;
	submit: (draft: Draft) => void;
	pending: boolean;
}) {
	const promptId = useId();
	const [prompt, setPrompt] = useState(task.prompt);
	const [repeat, setRepeat] = useState(task.repeat);
	const [time, setTime] = useState(local(task.at));
	const at = time === local(task.at) ? task.at : new Date(time).getTime();
	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				if (!pending && prompt.trim() && at > Date.now()) submit({ prompt, repeat, at });
			}}
		>
			<fieldset disabled={pending} className={styles.fields}>
				<label className={styles.field} htmlFor={promptId}>
					Prompt
					<TextArea
						id={promptId}
						rows={4}
						required
						maxLength={8000}
						value={prompt}
						onChange={(event) => setPrompt(event.target.value)}
					/>
				</label>
				<div className={styles.fieldPair}>
					<label className={styles.field}>
						Next run
						<input
							required
							type="datetime-local"
							step="1"
							value={time}
							onChange={(event) => setTime(event.target.value)}
						/>
					</label>
					<label className={styles.field}>
						Repeat
						<select value={repeat} onChange={(event) => setRepeat(event.target.value as Draft["repeat"])}>
							{Object.entries(cadence).map(([key, label]) => (
								<option key={key} value={key}>
									{label}
								</option>
							))}
						</select>
					</label>
				</div>
				{!(at > Date.now()) && <small>Choose a future time.</small>}
				{task.thread && <small>Delivers to thread “{task.thread}”.</small>}
				{task.status === "paused" && <small>Saving keeps this task paused.</small>}
				<div className={styles.actions}>
					<Button hierarchy="primary" type="submit" disabled={pending || !prompt.trim() || !(at > Date.now())}>
						Save changes
					</Button>
					<Button hierarchy="tertiary" type="button" onClick={cancel}>
						Cancel
					</Button>
				</div>
			</fieldset>
		</form>
	);
}

function Create({
	workspace,
	run,
	pending,
	cancel,
	saved,
}: {
	workspace: WorkspaceId;
	run: ReturnType<typeof useAction>["run"];
	pending: boolean;
	cancel: () => void;
	saved: (id: SessionId) => void;
}) {
	const [where, setWhere] = useState(workspace);
	const start = useStart(where);
	return (
		<TaskForm start={start} run={run} pending={pending} saved={saved} cancel={cancel}>
			<WorkspacePicker value={where} change={setWhere} />
			<small>Normal model costs and session tool permissions apply.</small>
		</TaskForm>
	);
}
