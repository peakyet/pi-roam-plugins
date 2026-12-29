import { Button } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { usePaneShown } from "@earendil-works/pi-roam/v1/web/layout";
import { useEffect, useRef, useState } from "react";
import { TaskForm } from "./create.tsx";
import { Schedule, type Task } from "./own.ts";
import styles from "./schedule.module.css";
import { FormBlock, Problem, type TaskAction, TaskRow } from "./task-row.tsx";

export function SessionSchedule({ session }: { session: SessionId }) {
	const hold = useHeld(Schedule, { session }, []);
	const shown = usePaneShown();
	const api = hold.kind === "ready" ? hold.held.plain : undefined;
	const [tasks, setTasks] = useState<readonly Task[]>();
	const [agentAccess, setAgentAccess] = useState<boolean>();
	const [creating, setCreating] = useState(false);
	const [refresh, setRefresh] = useState(0);
	const [saved, setSaved] = useState(false);
	const heading = useRef<HTMLHeadingElement>(null);
	const add = useRef<HTMLButtonElement>(null);
	const { run, pending, error } = useAction();
	const load = useAction();
	const overlap = load.overlap;
	// biome-ignore lint/correctness/useExhaustiveDependencies: Refresh rereads both the list and the grant.
	useEffect(() => {
		if (!api || pending || !shown) return;
		let stopped = false;
		void overlap(async (ctx) => {
			const [rows, { enabled }] = await Promise.all([api.list({}, ctx), api.agentAccess({}, ctx)]);
			return { rows, enabled };
		}).then((r) => {
			if (!stopped && r.kind === "done") {
				setTasks(r.value.rows);
				setAgentAccess(r.value.enabled);
			}
		});
		return () => {
			stopped = true;
		};
	}, [api, overlap, pending, refresh, shown]);

	async function change(id: string, action: TaskAction) {
		if (!api) return;
		const r = await run((ctx) => api.change({ id, action }, ctx));
		if (r.kind === "done") {
			setTasks(r.value);
			setSaved(false);
			if (action === "delete") heading.current?.focus();
		}
	}

	async function toggleAgentAccess(enabled: boolean) {
		if (!api) return;
		const r = await run((ctx) => api.setAgentAccess({ enabled }, ctx));
		if (r.kind === "done") setAgentAccess(r.value.enabled);
	}

	function finish() {
		setCreating(false);
		requestAnimationFrame(() => add.current?.focus());
	}

	const problem = (creating ? undefined : error) ?? load.error;
	return (
		<section className={styles.stack} aria-label="This session’s schedules">
			<div className={styles.header}>
				<h2 ref={heading} tabIndex={-1}>
					My tasks in this session{tasks ? ` · ${tasks.length}` : ""}
				</h2>
				<div className={styles.actions}>
					<Button
						ref={add}
						hierarchy={creating ? "secondary" : "primary"}
						aria-expanded={creating}
						disabled={!api || pending}
						onClick={() => {
							setSaved(false);
							setCreating(!creating);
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
			{hold.kind === "unavailable" && <Problem>Cannot load this session’s schedules.</Problem>}
			{problem && <Problem>{problem}</Problem>}
			{saved && <output>Task scheduled.</output>}
			{api && creating && (
				<FormBlock title="New task in this session">
					{error && <Problem>{error}</Problem>}
					<p className={styles.muted}>Normal model costs and session tool permissions apply.</p>
					<TaskForm
						session={session}
						run={run}
						pending={pending}
						saved={(_id, rows) => {
							setTasks(rows);
							setSaved(true);
							finish();
						}}
						cancel={finish}
					/>
				</FormBlock>
			)}
			{api && (
				<section className={styles.block} aria-label="Session permissions">
					<label className={styles.checkbox}>
						<input
							type="checkbox"
							checked={agentAccess ?? false}
							disabled={pending || agentAccess === undefined}
							onChange={(event) => void toggleAgentAccess(event.currentTarget.checked)}
						/>
						<strong>Agent access</strong>
					</label>
					<p className={styles.muted}>
						Lets this session’s agents manage your tasks here when the machine owner’s default access doesn’t
						apply. Turning it off doesn’t cancel tasks.
					</p>
				</section>
			)}
			{!api || !tasks ? (
				!problem && (api || hold.kind === "loading") && <output>Loading tasks…</output>
			) : tasks.length === 0 ? (
				<div className={styles.block}>
					<strong>No tasks in this session yet.</strong>
					<p>Use New task to schedule a prompt.</p>
				</div>
			) : (
				<div className={styles.stack}>
					{tasks.map((task) => (
						<TaskRow
							key={task.id}
							task={task}
							pending={pending}
							change={(action) => void change(task.id, action)}
						/>
					))}
				</div>
			)}
		</section>
	);
}
