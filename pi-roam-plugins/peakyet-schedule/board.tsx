import { Button } from "@earendil-works/elanor-react";
import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CalendarMonthIcon, useAction, useHeld, useLinks, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SavedModel, TaskForm, useStart, WorkspacePicker } from "./create.tsx";
import { type Card, type Draft, Manager } from "./own.ts";
import styles from "./schedule.module.css";

export function BoardButton({
	workspace,
	rail,
	onExit,
	onNavigate,
}: {
	workspace: WorkspaceId;
	rail?: boolean;
	onExit?: () => void;
	onNavigate?: () => void;
}) {
	const [open, setOpen] = useState(false);
	const modal = useRef<HTMLDialogElement>(null);
	const show = () => {
		setOpen(true);
		modal.current?.showModal();
	};
	return (
		<>
			{rail ? (
				<Button hierarchy="tertiary" iconStart={<CalendarMonthIcon />} aria-haspopup="dialog" onClick={show}>
					<span className={styles.railLabel}>Schedules</span>
				</Button>
			) : (
				<button type="button" aria-haspopup="dialog" onClick={show}>
					Schedule manager
				</button>
			)}
			{createPortal(
				<dialog
					aria-label="Schedule manager"
					onMouseDown={(e) => e.stopPropagation()}
					onKeyDown={(e) => e.stopPropagation()}
					className={`${styles.panel} ${styles.board}`}
					ref={modal}
					onClose={() => {
						setOpen(false);
						onExit?.();
					}}
				>
					{open && (
						<Board
							workspace={workspace}
							close={() => modal.current?.close()}
							navigate={() => {
								modal.current?.close();
								onNavigate?.();
							}}
						/>
					)}
				</dialog>,
				document.body,
			)}
		</>
	);
}
const lanes = ["Upcoming", "Paused", "Failed", "Completed"] as const;
const lane = { active: "Upcoming", sending: "Upcoming", paused: "Paused", failed: "Failed", done: "Completed" };
const cadence = { once: "Once", hourly: "Every hour", daily: "Every 24 hours", weekly: "Every 7 days" };
const stamp = (ms: number) => new Date(ms).toLocaleString();
function local(ms: number) {
	const d = new Date(ms);
	return new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
}
type Operation = { kind: "edit"; card: Card; draft: Draft } | { kind: "pause" | "resume" | "delete"; card: Card };
function Board({ workspace, close, navigate }: { workspace: WorkspaceId; close: () => void; navigate: () => void }) {
	const hold = useHeld(Manager, {}, []);
	const api = hold.kind === "ready" ? hold.held.plain : undefined;
	const [cards, setCards] = useState<readonly Card[]>();
	const [crossSessionAccess, setCrossSessionAccess] = useState<boolean>();
	const [search, setSearch] = useState("");
	const [filter, setFilter] = useState("All");
	const [creating, setCreating] = useState(false);
	const [created, setCreated] = useState<SessionId>();
	const [editing, setEditing] = useState<Card>();
	const [deleting, setDeleting] = useState<string>();
	const [refresh, setRefresh] = useState(0);
	const { overlap, error: loadError } = useAction();
	const { run, pending, error } = useAction();
	const epoch = useRef(0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: Refresh restarts the list poll immediately.
	useEffect(() => {
		if (!api || pending) return;
		let stopped = false;
		async function load() {
			if (!api) return;
			const seq = ++epoch.current;
			const r = await overlap(async (ctx) => {
				const [cards, { enabled }] = await Promise.all([api.list({}, ctx), api.crossSessionAccess({}, ctx)]);
				return { cards, enabled };
			});
			if (!stopped && seq === epoch.current && r.kind === "done") {
				setCards(r.value.cards);
				setCrossSessionAccess(r.value.enabled);
			}
		}
		void load();
		const timer = setInterval(() => {
			if (!document.hidden) void load();
		}, 15000);
		return () => {
			stopped = true;
			clearInterval(timer);
		};
	}, [api, overlap, pending, refresh]);
	async function toggleCrossSessionAccess(enabled: boolean) {
		if (!api) return;
		++epoch.current;
		const result = await run((ctx) => api.setCrossSessionAccess({ enabled }, ctx));
		if (result.kind === "done") setCrossSessionAccess(result.value.enabled);
	}
	const hasCompleted = cards?.some((card) => card.status === "done") ?? false;
	async function clearCompleted() {
		if (!api || pending || !hasCompleted) return;
		++epoch.current;
		const result = await run((ctx) => api.clearCompleted({}, ctx));
		if (result.kind === "done") {
			setCards(result.value);
			setDeleting(undefined);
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
			setEditing(undefined);
			setDeleting(undefined);
		}
	}
	if (!api)
		return (
			<header>
				<strong>{hold.kind === "loading" ? "Loading tasks…" : "Cannot load schedules."}</strong>
				<button type="button" disabled={pending} onClick={close}>
					Close
				</button>
			</header>
		);
	const matches = (cards ?? []).filter((t) => t.prompt.toLowerCase().includes(search.trim().toLowerCase()));
	const visible = matches
		.filter((t) => filter === "All" || lane[t.status] === filter)
		.sort((a, b) => {
			if (a.status === "done" && b.status === "done") return b.last - a.last;
			if (a.status === "done") return 1;
			if (b.status === "done") return -1;
			return a.at - b.at;
		});
	const problem = error ?? loadError;
	return (
		<div className={styles.shell}>
			<aside className={styles.sidebar} aria-label="Task filters">
				<div className={styles.brand}>
					<CalendarMonthIcon />
					<strong>Schedules</strong>
				</div>
				<div className={styles.sideLabel}>LIBRARY</div>
				<nav className={styles.filters} aria-label="Filter tasks">
					{["All", ...lanes].map((name) => (
						<button
							type="button"
							key={name}
							aria-pressed={filter === name}
							aria-label={`${name} · ${matches.filter((t) => name === "All" || lane[t.status] === name).length}`}
							onClick={() => {
								if (!pending) {
									setFilter(name);
									setCreating(false);
									setEditing(undefined);
								}
							}}
						>
							<span className={styles.filterDot} data-state={name} />
							<span>{name === "All" ? "All tasks" : name}</span>
							<span className={styles.count}>
								{matches.filter((t) => name === "All" || lane[t.status] === name).length}
							</span>
						</button>
					))}
				</nav>
				<div className={styles.sideFoot}>
					<span className={styles.liveDot} />
					Synced with Pi<small>Updates every 15 seconds</small>
				</div>
			</aside>
			<div className={styles.main}>
				<header className={styles.toolbar}>
					<div>
						<h1>{creating ? "New task" : editing ? "Edit task" : filter === "All" ? "All tasks" : filter}</h1>
						<span className={styles.subtitle}>
							{creating || editing
								? "Set it once. Pi takes it from here."
								: `${visible.length} ${visible.length === 1 ? "task" : "tasks"} across your conversations`}
						</span>
					</div>
					<section>
						{!creating && !editing && (
							<button
								className={styles.primary}
								type="button"
								disabled={pending}
								onClick={() => {
									setCreating(true);
									setCreated(undefined);
									setDeleting(undefined);
								}}
							>
								<span aria-hidden="true">＋</span> New task
							</button>
						)}
						<button
							className={styles.iconButton}
							type="button"
							disabled={pending}
							aria-label="Refresh"
							title="Refresh"
							onClick={() => setRefresh((n) => n + 1)}
						>
							<Glyph kind="refresh" />
						</button>
						<button
							className={styles.iconButton}
							type="button"
							disabled={pending}
							aria-label="Close"
							title="Close"
							onClick={close}
						>
							<Glyph kind="close" />
						</button>
					</section>
				</header>
				<div className={styles.content}>
					{!creating && !editing && (
						<p className={styles.notice}>
							<label className={styles.agentAccess}>
								<input
									type="checkbox"
									checked={crossSessionAccess ?? false}
									disabled={pending || crossSessionAccess === undefined}
									onChange={(event) => void toggleCrossSessionAccess(event.currentTarget.checked)}
								/>
								Cross-session agent access
							</label>
							Allows agents in every session on this Pi, including shared sessions, to read and change your
							schedules in sessions you can send to.
						</p>
					)}
					{problem && (
						<p className={styles.notice} role="alert">
							{problem}
						</p>
					)}
					{created && (
						<section className={styles.success} aria-live="polite">
							<span aria-hidden="true">✓</span>
							<strong>Task scheduled</strong>
							<SavedModel session={created} />
						</section>
					)}
					{creating ? (
						<Create
							workspace={workspace}
							pending={pending}
							run={run}
							cancel={() => setCreating(false)}
							saved={(id) => {
								setCreated(id);
								setCreating(false);
								setFilter("All");
								setSearch("");
								setRefresh((n) => n + 1);
							}}
						/>
					) : editing ? (
						<Editor
							task={editing}
							cancel={() => setEditing(undefined)}
							pending={pending}
							submit={(draft) => save({ kind: "edit", card: editing, draft })}
						/>
					) : (
						<>
							<div className={styles.listTools}>
								<label className={styles.search}>
									<Glyph kind="search" />
									<input
										type="search"
										aria-label="Search prompts"
										placeholder="Search tasks…"
										value={search}
										onChange={(e) => setSearch(e.target.value)}
									/>
								</label>
								<button type="button" disabled={pending || !hasCompleted} onClick={clearCompleted}>
									Clear completed
								</button>
							</div>
							{!cards ? (
								<div className={styles.empty}>Loading tasks…</div>
							) : !visible.length ? (
								<div className={styles.empty}>
									<CalendarMonthIcon />
									<h2>{!cards.length ? "No schedules yet." : "Nothing here yet"}</h2>
									<p>
										{!cards.length
											? "Select New task to create one."
											: search
												? "Try another search or filter."
												: `Your ${filter.toLowerCase()} tasks will appear here.`}
									</p>
								</div>
							) : (
								<div className={styles.taskList}>
									<div className={styles.listHeader}>
										<span>Task</span>
										<span>Schedule</span>
									</div>
									{visible.map((t) => (
										<article key={t.id} className={styles.taskRow}>
											<div className={styles.taskBody}>
												<span className={styles.badge} data-state={lane[t.status]}>
													{t.status === "sending" ? "Sending" : lane[t.status]}
												</span>
												{t.prompt.length > 150 ? (
													<details>
														<summary>{t.prompt.slice(0, 150)}…</summary>
														<div className={styles.prompt}>{t.prompt}</div>
													</details>
												) : (
													<div className={styles.prompt}>{t.prompt}</div>
												)}
												<Destination card={t} navigate={navigate} />
											</div>
											<div className={styles.taskMeta}>
												<time dateTime={new Date(t.at).toISOString()}>
													{new Date(t.at).toLocaleDateString(undefined, {
														month: "short",
														day: "numeric",
													})}
													<span>
														{new Date(t.at).toLocaleTimeString(undefined, {
															hour: "numeric",
															minute: "2-digit",
														})}
													</span>
												</time>
												<small>{cadence[t.repeat]}</small>
												{t.last > 0 && (
													<details className={styles.delivery}>
														<summary>Delivery details</summary>
														<p>
															{t.result || "Sending"} · {stamp(t.last)}
														</p>
													</details>
												)}
											</div>
											<div className={styles.rowActions}>
												{t.status !== "sending" && (
													<section>
														{deleting === t.id ? (
															<>
																<strong>Delete task?</strong>
																<button
																	type="button"
																	disabled={pending}
																	onClick={() => save({ kind: "delete", card: t })}
																>
																	Confirm delete
																</button>
																<button type="button" onClick={() => setDeleting(undefined)}>
																	Cancel
																</button>
															</>
														) : (
															<>
																{(t.status === "active" || t.status === "paused") && (
																	<>
																		<button
																			type="button"
																			disabled={pending}
																			onClick={() => {
																				setDeleting(undefined);
																				setEditing(t);
																			}}
																		>
																			Edit
																		</button>
																		<button
																			type="button"
																			disabled={pending}
																			onClick={() =>
																				save({
																					kind: t.status === "active" ? "pause" : "resume",
																					card: t,
																				})
																			}
																		>
																			{t.status === "active"
																				? "Pause"
																				: t.repeat === "once" && t.at <= Date.now()
																					? "Resume now"
																					: "Resume"}
																		</button>
																	</>
																)}
																<button
																	type="button"
																	disabled={pending}
																	onClick={() => setDeleting(t.id)}
																>
																	Delete
																</button>
															</>
														)}
													</section>
												)}
											</div>
										</article>
									))}
								</div>
							)}
						</>
					)}
				</div>
				<footer className={styles.footer}>
					<span>{Intl.DateTimeFormat().resolvedOptions().timeZone}</span>
					<span>Completed means delivered. Open the session for results.</span>
				</footer>
			</div>
		</div>
	);
}
function Glyph({ kind }: { kind: "close" | "search" | "refresh" }) {
	return (
		<svg
			aria-hidden="true"
			width="18"
			height="18"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.7"
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			{kind === "close" ? (
				<path d="m6 6 12 12M18 6 6 18" />
			) : kind === "search" ? (
				<>
					<circle cx="10.5" cy="10.5" r="6.5" />
					<path d="m16 16 4 4" />
				</>
			) : (
				<>
					<path d="M20 7v5h-5M4 17v-5h5" />
					<path d="M6 7a7 7 0 0 1 11-1l3 6M4 12l3 6a7 7 0 0 0 11-1" />
				</>
			)}
		</svg>
	);
}

function Destination({ card, navigate }: { card: Card; navigate: () => void }) {
	const place = useWorkspace(card.session, ["info"]);
	const links = useLinks();
	return (
		<button
			type="button"
			disabled={place.kind !== "ready"}
			className={styles.destination}
			onClick={() => {
				navigate();
				links.open({ kind: "workspace", workspace: card.session });
			}}
		>
			{place.kind === "ready"
				? `${place.held.data.info.name} ↗`
				: place.kind === "loading"
					? "Loading session…"
					: "Session unavailable"}
		</button>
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
	const [prompt, setPrompt] = useState(task.prompt);
	const [repeat, setRepeat] = useState(task.repeat);
	const [time, setTime] = useState(local(task.at));
	const at = time === local(task.at) ? task.at : new Date(time).getTime();
	return (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				e.stopPropagation();
				submit({ prompt, repeat, at });
			}}
		>
			<strong>Edit {task.status} task</strong>
			<label>
				Prompt
				<textarea rows={6} maxLength={8000} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
			</label>
			<section>
				<label>
					Next run
					<input required type="datetime-local" step="1" value={time} onChange={(e) => setTime(e.target.value)} />
				</label>
				<label>
					Repeat
					<select value={repeat} onChange={(e) => setRepeat(e.target.value as Draft["repeat"])}>
						{Object.entries(cadence).map(([key, label]) => (
							<option key={key} value={key}>
								{label}
							</option>
						))}
					</select>
				</label>
			</section>
			{!(at > Date.now()) && <p>Choose a future time.</p>}
			{task.status === "paused" && <p>Saving keeps this task paused.</p>}
			<section>
				<button className={styles.primary} type="submit" disabled={pending || !prompt.trim() || !(at > Date.now())}>
					Save changes
				</button>
				<button type="button" disabled={pending} onClick={cancel}>
					Cancel
				</button>
			</section>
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
			<strong>New task</strong>
			<WorkspacePicker value={where} change={setWhere} />
			<small>Normal model costs and session tool permissions apply.</small>
		</TaskForm>
	);
}
