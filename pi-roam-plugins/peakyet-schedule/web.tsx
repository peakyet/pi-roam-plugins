import { defineFacet, PI_WORKSPACE, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld, useLinks, useMe, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BoardButton } from "./board.tsx";
import { TaskForm, useStart } from "./create.tsx";
import { Schedule, type Task } from "./own.ts";
import { schedulePlugin } from "./plugin.ts";
import styles from "./schedule.module.css";
export default defineFacet((_host, self) => {
	self.contribute(CodingRailSections, [
		{ slot: "header", part: schedulePlugin.id("manager-link"), order: 3, component: RailButton },
	]);
	composerPart(self, { slot: "controls", part: schedulePlugin.id("open"), component: Button });
});
function RailButton({ root }: { root: WorkspaceId }) {
	const me = useMe();
	return me?.kind === "person" && me.owner ? <BoardButton rail workspace={root} /> : null;
}
function Button({ where }: ComposerButtonProps) {
	const me = useMe();
	if (me?.kind !== "person" || !me.owner) return null;
	return where.session ? (
		<Scheduler key={where.session} session={where.session} />
	) : (
		<Start key={where.workspace} workspace={where.workspace} />
	);
}
function Start({ workspace }: { workspace: WorkspaceId }) {
	const start = useStart(workspace);
	return <Scheduler start={start} />;
}
function Scheduler({ session, start }: { session?: SessionId; start?: ReturnType<typeof useStart> }) {
	const parent = useWorkspace(session, ["info"]);
	const workspace =
		start?.workspace ?? (parent.kind === "ready" ? parent.held.data.info.parent : null) ?? PI_WORKSPACE;
	const links = useLinks();
	const [created, setCreated] = useState<SessionId>();
	const target = session ?? created;
	const hold = useHeld(Schedule, target ? { session: target } : undefined, []);
	const api = hold.kind === "ready" ? hold.held.plain : undefined;
	const dialog = useRef<HTMLDialogElement>(null);
	const [tasks, setTasks] = useState<readonly Task[]>([]);
	const [agentAccess, setAgentAccess] = useState<boolean>();
	const { run, pending, error } = useAction();
	if (session && !api) return null;
	async function update() {
		if (!api) return;
		setAgentAccess(undefined);
		const r = await run(async (ctx) => {
			const tasks = await api.list({}, ctx);
			const { enabled } = await api.agentAccess({}, ctx);
			return { tasks, enabled };
		});
		if (r.kind === "done") {
			setTasks(r.value.tasks);
			setAgentAccess(r.value.enabled);
		}
	}
	async function change(id: string, action: "pause" | "resume" | "delete") {
		if (!api) return;
		const r = await run((ctx) => api.change({ id, action }, ctx));
		if (r.kind === "done") setTasks(r.value);
	}

	async function toggleAgentAccess(enabled: boolean) {
		if (!api) return;
		const r = await run((ctx) => api.setAgentAccess({ enabled }, ctx));
		if (r.kind === "done") setAgentAccess(r.value.enabled);
	}

	return (
		<>
			<button
				className={styles.clock}
				type="button"
				aria-label="Schedule tasks"
				title="Schedule tasks"
				onClick={() => {
					dialog.current?.showModal();
					void update();
				}}
			>
				<svg
					width="18"
					height="18"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					strokeWidth="1.8"
					strokeLinecap="round"
					aria-hidden="true"
				>
					<circle cx="12" cy="12" r="9" />
					<path d="M12 6v6l4 2" />
				</svg>
			</button>
			{createPortal(
				<dialog
					className={styles.panel}
					ref={dialog}
					aria-label="Schedule tasks"
					onMouseDown={(e) => e.stopPropagation()}
					onKeyDown={(e) => e.stopPropagation()}
					onCancel={(e) => {
						if (pending) e.preventDefault();
					}}
					onClose={() => {
						if (created) {
							setCreated(undefined);
							setTasks([]);
							setAgentAccess(undefined);
						}
					}}
				>
					<header>
						<strong>Schedule tasks</strong>
						<BoardButton
							workspace={workspace}
							onExit={() => {
								void update();
							}}
							onNavigate={() => dialog.current?.close()}
						/>
						<button type="button" disabled={pending} onClick={() => dialog.current?.close()}>
							Close
						</button>
					</header>
					<p>
						Runs in {target ? "this session’s" : "a new session’s"} main conversation, even with your browser
						closed. Normal model costs and tool permissions apply.
					</p>
					{created && (
						<section>
							<button
								type="button"
								onClick={() => {
									dialog.current?.close();
									links.open({ kind: "workspace", workspace: created });
								}}
							>
								Open scheduled session
							</button>
						</section>
					)}
					<TaskForm
						key={target ?? "new"}
						start={start}
						session={target}
						run={run}
						pending={pending}
						saved={(id, tasks) => {
							if (!session) {
								setCreated(id);
								setAgentAccess(false);
							}
							setTasks(tasks);
						}}
					/>
					{target && (
						<p>
							<label className={styles.agentAccess}>
								<input
									type="checkbox"
									checked={agentAccess ?? false}
									disabled={!api || pending || agentAccess === undefined}
									onChange={(event) => void toggleAgentAccess(event.currentTarget.checked)}
								/>{" "}
								Agent access
							</label>{" "}
							Lets this session's agents manage your tasks here when they cannot use the machine owner’s default
							access. Turning it off does not cancel tasks.
						</p>
					)}
					{error && <p role="alert">{error}</p>}
					{target && (
						<header>
							<strong>My tasks · {tasks.length}</strong>
							<button disabled={pending} type="button" onClick={update}>
								Refresh
							</button>
						</header>
					)}
					{tasks.map((t) => (
						<article key={t.id}>
							<strong>{t.prompt}</strong>
							<p>
								{t.status} · {t.repeat} · {new Date(t.at).toLocaleString()}
							</p>
							{t.result && (
								<p>
									{t.result} · {new Date(t.last).toLocaleString()}
								</p>
							)}
							<section>
								{(t.status === "paused" || t.status === "active") && (
									<button
										type="button"
										disabled={pending}
										onClick={() => change(t.id, t.status === "active" ? "pause" : "resume")}
									>
										{t.status === "active"
											? "Pause"
											: t.repeat === "once" && t.at <= Date.now()
												? "Resume now"
												: "Resume"}
									</button>
								)}
								<button
									type="button"
									disabled={pending || t.status === "sending"}
									onClick={() => change(t.id, "delete")}
								>
									Delete
								</button>
							</section>
						</article>
					))}
				</dialog>,
				document.body,
			)}
		</>
	);
}
