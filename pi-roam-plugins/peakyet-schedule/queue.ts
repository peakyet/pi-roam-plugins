import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { invalid, type PersonId, type SessionId } from "@earendil-works/pi-roam/v1";
import type { Card, Draft, Task } from "./own.ts";
export type Scope = { person: PersonId; session: SessionId };
export type DraftWithThread = Draft & { readonly thread?: string | null };
type Job = Scope & Omit<Task, "thread"> & { readonly thread: string | null };

/** A delivery failure whose message can be shown as the task result. */
export class DeliveryError extends Error {}

/** Validates a thread name from a task draft: absent or null targets the main agent. */
export function checkedThread(thread: string | null | undefined): string | null {
	if (thread === undefined || thread === null) return null;
	if (thread.trim() === "") throw invalid("args", "Schedule: enter a subagent’s name for thread.");
	if (thread.length > 200) throw invalid("args", "Schedule: a thread name is at most 200 characters.");
	if (thread === "main")
		throw invalid("args", "Schedule: thread is a subagent’s name; omit it to target the main agent.");
	return thread;
}

function listed<T>(rows: T[]): T[] {
	for (const row of rows) {
		const stored = row as T & { thread?: string | null };
		if (stored.thread === null || stored.thread === undefined) delete stored.thread;
	}
	return rows;
}

// Fixed elapsed intervals, anchored to the first occurrence. Skip missed intervals.
function next(at: number, repeat: Draft["repeat"], now: number) {
	const period = { once: 0, hourly: 1, daily: 24, weekly: 168 }[repeat] * 3600000;
	return !period || at > now ? at : at + (Math.floor((now - at) / period) + 1) * period;
}
export class Queue {
	readonly db: DatabaseSync;
	constructor(path: string) {
		this.db = new DatabaseSync(path);
		this.db.exec(`CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,person TEXT,session TEXT,prompt TEXT,at INTEGER,repeat TEXT,status TEXT,last INTEGER,result TEXT,thread TEXT) STRICT;
 CREATE INDEX IF NOT EXISTS due ON jobs(status,at);
 CREATE INDEX IF NOT EXISTS by_owner_session ON jobs(person,session);
 CREATE TABLE IF NOT EXISTS agent_access(session TEXT PRIMARY KEY, person TEXT NOT NULL) STRICT;
 UPDATE jobs SET status='failed',result='Interrupted; check the transcript before rescheduling.' WHERE status='sending'`);
		const columns = (this.db.prepare("PRAGMA table_info(jobs)").all() as { name: string }[]).map(({ name }) => name);
		if (!columns.includes("thread")) this.db.exec("ALTER TABLE jobs ADD COLUMN thread TEXT");
	}
	agentOwner(session: SessionId) {
		const row = this.db.prepare("SELECT person FROM agent_access WHERE session=?").get(session);
		return row?.person as PersonId | undefined;
	}
	grantAgentAccess({ session, person }: Scope) {
		this.db.prepare("INSERT OR REPLACE INTO agent_access (session, person) VALUES (?, ?)").run(session, person);
	}
	revokeAgentAccess({ session, person }: Scope) {
		this.db.prepare("DELETE FROM agent_access WHERE session=? AND person=?").run(session, person);
	}
	scheduledSessions(person: PersonId) {
		return (
			this.db.prepare("SELECT DISTINCT session FROM jobs WHERE person=? ORDER BY session").all(person) as {
				session: SessionId;
			}[]
		).map(({ session }) => session);
	}
	board(person: PersonId) {
		return listed(
			this.db
				.prepare(
					"SELECT session,id,prompt,at,repeat,status,last,result,thread FROM jobs WHERE person=? ORDER BY at,id",
				)
				.all(person) as Card[],
		);
	}
	clearCompleted(person: PersonId) {
		this.db.prepare("DELETE FROM jobs WHERE person=? AND status='done'").run(person);
		return this.board(person);
	}
	edit(scope: Scope, id: string, before: Task, draft: DraftWithThread, now: number) {
		if (!draft.prompt.trim() || draft.at <= now) throw invalid("args", "Enter a prompt and a future time.");
		const thread = draft.thread === undefined ? (before.thread ?? null) : checkedThread(draft.thread);
		// Stale editors cannot overwrite a delivery or a change made in another tab.
		const result = this.db
			.prepare(
				`UPDATE jobs SET prompt=?,at=?,repeat=?,thread=? WHERE person=? AND session=? AND id=? AND status IN ('active','paused') AND at=? AND status=? AND prompt=? AND repeat=? AND last=? AND thread IS ?`,
			)
			.run(
				draft.prompt.trim(),
				draft.at,
				draft.repeat,
				thread,
				scope.person,
				scope.session,
				id,
				before.at,
				before.status,
				before.prompt,
				before.repeat,
				before.last,
				before.thread ?? null,
			);
		if (!result.changes) throw invalid("args", "Task changed. Refresh and try again.");
	}
	list({ person, session }: Scope) {
		return listed(
			this.db
				.prepare(
					"SELECT id,prompt,at,repeat,status,last,result,thread FROM jobs WHERE person=? AND session=? ORDER BY at",
				)
				.all(person, session) as Task[],
		);
	}
	add(scope: Scope, draft: DraftWithThread, now: number) {
		if (!draft.prompt.trim() || draft.at <= now) throw invalid("args", "Enter a prompt and a future date.");
		const thread = checkedThread(draft.thread);
		if (this.list(scope).length >= 100) throw invalid("args", "Delete an old task first (100 maximum).");
		this.db
			.prepare(
				"INSERT INTO jobs (id,person,session,prompt,at,repeat,status,last,result,thread) VALUES (?,?,?,?,?,?,'active',0,'',?)",
			)
			.run(randomUUID(), scope.person, scope.session, draft.prompt.trim(), draft.at, draft.repeat, thread);
		return this.list(scope);
	}
	change(scope: Scope, id: string, action: "pause" | "resume" | "delete", now: number) {
		const row = this.list(scope).find((t) => t.id === id);
		if (!row || row.status === "sending") throw invalid("args", "Task unavailable.");
		if (action === "delete") this.db.prepare("DELETE FROM jobs WHERE id=?").run(id);
		else if (action === "pause" && row.status === "active")
			this.db.prepare("UPDATE jobs SET status='paused' WHERE id=?").run(id);
		else if (action === "resume" && row.status === "paused")
			this.db.prepare("UPDATE jobs SET status='active',at=? WHERE id=?").run(next(row.at, row.repeat, now), id);
		return this.list(scope);
	}
	async tick(now: number, send: (job: Job) => Promise<string | undefined> | Promise<void> | string | undefined) {
		// Claim before any await. Never blindly retry a delivery with unknown outcome.
		const job = this.db
			.prepare(
				`UPDATE jobs SET status='sending',last=? WHERE id=(SELECT id FROM jobs WHERE status='active' AND at<=? ORDER BY at LIMIT 1) RETURNING *`,
			)
			.get(now, now) as Job | undefined;
		if (!job) return;
		let result: string;
		try {
			const sent = await send(job);
			result = typeof sent === "string" ? sent : "Sent to Pi";
		} catch (error) {
			const reason =
				error instanceof DeliveryError
					? error.message
					: job.thread
						? `Delivery to thread “${job.thread}” not confirmed. Check the thread’s transcript.`
						: "Delivery not confirmed. Check session access and transcript.";
			this.db.prepare("UPDATE jobs SET status='failed',result=? WHERE id=?").run(reason, job.id);
			return;
		}
		this.db
			.prepare("UPDATE jobs SET status=?,at=?,result=? WHERE id=?")
			.run(job.repeat === "once" ? "done" : "active", next(job.at, job.repeat, now), result, job.id);
	}
}
