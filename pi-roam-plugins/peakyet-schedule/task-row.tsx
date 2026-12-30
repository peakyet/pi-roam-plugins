import { Button, Notice } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { ChevronRightIcon, useLinks, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useSessionDestination } from "./destinations.ts";
import type { Draft, Task } from "./own.ts";
import styles from "./schedule.module.css";

export const lanes = ["Upcoming", "Paused", "Failed", "Completed"] as const;
export const lane = {
	active: "Upcoming",
	sending: "Upcoming",
	paused: "Paused",
	failed: "Failed",
	done: "Completed",
} as const;
export const cadence: Record<Draft["repeat"], string> = {
	once: "Once",
	hourly: "Every hour",
	daily: "Every 24 hours",
	weekly: "Every 7 days",
};
export type TaskAction = "pause" | "resume" | "delete";
const stamp = (time: number) => new Date(time).toLocaleString();

export function ScheduleView({ scope, children }: { scope: "session" | "all"; children: ReactNode }) {
	return (
		<section aria-label="Schedule" className={styles.view} data-schedule-view={scope}>
			<div className={styles.content}>{children}</div>
		</section>
	);
}

export function Problem({ children }: { children: string }) {
	return (
		<Notice.Root className={styles.notice} role="alert" semantic="negative" live={false}>
			<Notice.Icon />
			<Notice.Title>{children}</Notice.Title>
		</Notice.Root>
	);
}

export function FormBlock({ title, children }: { title: string; children: ReactNode }) {
	const heading = useRef<HTMLHeadingElement>(null);
	const id = useId();
	useEffect(() => heading.current?.focus(), []);
	return (
		<section className={styles.block} aria-labelledby={id}>
			<h3 id={id} ref={heading} tabIndex={-1}>
				{title}
			</h3>
			{children}
		</section>
	);
}

export function OpenSession({ session, children }: { session: SessionId; children: ReactNode }) {
	const links = useLinks();
	const destination = useSessionDestination(session);
	return (
		<Button
			className={styles.destination}
			hierarchy="tertiary"
			density="compact"
			iconEnd={<ChevronRightIcon />}
			disabled={destination === undefined}
			onClick={() => {
				if (destination) links.open({ kind: "workspace", workspace: session }, destination);
			}}
		>
			{children}
		</Button>
	);
}

function Destination({ session }: { session: SessionId }) {
	const place = useWorkspace(session, ["info"]);
	return place.kind === "ready" ? (
		<OpenSession session={session}>{place.held.data.info.name}</OpenSession>
	) : (
		<small>{place.kind === "loading" ? "Loading session…" : "Session unavailable"}</small>
	);
}

export function TaskRow({
	task,
	session,
	pending,
	change,
	edit,
}: {
	task: Task;
	session?: SessionId;
	pending: boolean;
	change: (action: TaskAction) => void;
	edit?: () => void;
}) {
	const [deleting, setDeleting] = useState(false);
	const confirm = useRef<HTMLButtonElement>(null);
	const remove = useRef<HTMLButtonElement>(null);
	const id = useId();
	return (
		<article className={styles.block} aria-labelledby={id}>
			<div className={styles.metadata}>
				<span className={styles.badge} data-state={task.status}>
					{task.status === "sending" ? "Sending" : lane[task.status]}
				</span>
				<time dateTime={new Date(task.at).toISOString()}>{stamp(task.at)}</time>
				<span>{cadence[task.repeat]}</span>
			</div>
			{task.prompt.length > 150 ? (
				<details className={styles.prompt}>
					<summary id={id}>{task.prompt.slice(0, 150)}…</summary>
					<p>{task.prompt}</p>
				</details>
			) : (
				<p className={styles.prompt} id={id}>
					{task.prompt}
				</p>
			)}
			{session && <Destination session={session} />}
			{task.last > 0 && (
				<details className={styles.delivery}>
					<summary>Delivery details</summary>
					<p>
						{task.result || "Sending"} · {stamp(task.last)}
					</p>
				</details>
			)}
			{task.status !== "sending" && (
				<div className={styles.actions}>
					{deleting ? (
						<>
							<strong>Delete task?</strong>
							<Button
								ref={confirm}
								hierarchy="secondary"
								semantic="negative"
								disabled={pending}
								onClick={() => change("delete")}
							>
								Confirm delete
							</Button>
							<Button
								hierarchy="tertiary"
								disabled={pending}
								onClick={() => {
									setDeleting(false);
									requestAnimationFrame(() => remove.current?.focus());
								}}
							>
								Cancel
							</Button>
						</>
					) : (
						<>
							{(task.status === "active" || task.status === "paused") && (
								<>
									{edit && (
										<Button hierarchy="tertiary" disabled={pending} onClick={edit}>
											Edit
										</Button>
									)}
									<Button
										hierarchy="tertiary"
										disabled={pending}
										onClick={() => change(task.status === "active" ? "pause" : "resume")}
									>
										{task.status === "active"
											? "Pause"
											: task.repeat === "once" && task.at <= Date.now()
												? "Resume now"
												: "Resume"}
									</Button>
								</>
							)}
							<Button
								ref={remove}
								hierarchy="tertiary"
								disabled={pending}
								onClick={() => {
									setDeleting(true);
									requestAnimationFrame(() => confirm.current?.focus());
								}}
							>
								Delete
							</Button>
						</>
					)}
				</div>
			)}
		</article>
	);
}
