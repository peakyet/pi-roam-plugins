import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { invalid, type PersonId, type SessionId } from "@earendil-works/pi-roam/v1";
import type { Card, Draft, Task } from "./own.ts";
export type Scope = { person: PersonId; session: SessionId };
type Job = Scope & Task;
// Fixed elapsed intervals, anchored to the first occurrence. Skip missed intervals.
function next(at: number, repeat: Draft["repeat"], now: number) {
	const period = { once: 0, hourly: 1, daily: 24, weekly: 168 }[repeat] * 3600000;
	return !period || at > now ? at : at + (Math.floor((now - at) / period) + 1) * period;
}
export class Queue {
	readonly db: DatabaseSync;
	constructor(path: string) {
		this.db = new DatabaseSync(path);
		this.db.exec(`CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,person TEXT,session TEXT,prompt TEXT,at INTEGER,repeat TEXT,status TEXT,last INTEGER,result TEXT) STRICT;
 CREATE INDEX IF NOT EXISTS due ON jobs(status,at);
 CREATE INDEX IF NOT EXISTS by_owner_session ON jobs(person,session);
 CREATE TABLE IF NOT EXISTS agent_access(session TEXT PRIMARY KEY, person TEXT NOT NULL) STRICT;
 CREATE TABLE IF NOT EXISTS cross_session_access(singleton INTEGER PRIMARY KEY CHECK(singleton=1), person TEXT NOT NULL) STRICT;
 UPDATE jobs SET status='failed',result='Interrupted; check the transcript before rescheduling.' WHERE status='sending'`);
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
	crossSessionOwner() {
		const row = this.db.prepare("SELECT person FROM cross_session_access WHERE singleton=1").get();
		return row?.person as PersonId | undefined;
	}
	setCrossSessionOwner(person: PersonId, enabled: boolean) {
		if (enabled) this.db.prepare("INSERT OR REPLACE INTO cross_session_access VALUES (1, ?)").run(person);
		else this.db.prepare("DELETE FROM cross_session_access WHERE singleton=1 AND person=?").run(person);
	}
	scheduledSessions(person: PersonId) {
		return (
			this.db.prepare("SELECT DISTINCT session FROM jobs WHERE person=? ORDER BY session").all(person) as {
				session: SessionId;
			}[]
		).map(({ session }) => session);
	}
	board(person: PersonId) {
		return this.db
			.prepare("SELECT session,id,prompt,at,repeat,status,last,result FROM jobs WHERE person=? ORDER BY at,id")
			.all(person) as Card[];
	}
	clearCompleted(person: PersonId) {
		this.db.prepare("DELETE FROM jobs WHERE person=? AND status='done'").run(person);
		return this.board(person);
	}
	edit(scope: Scope, id: string, before: Task, draft: Draft, now: number) {
		if (!draft.prompt.trim() || draft.at <= now) throw invalid("args", "Enter a prompt and a future time.");
		// Stale editors cannot overwrite a delivery or a change made in another tab.
		const result = this.db
			.prepare(
				`UPDATE jobs SET prompt=?,at=?,repeat=? WHERE person=? AND session=? AND id=? AND status IN ('active','paused') AND at=? AND status=? AND prompt=? AND repeat=? AND last=?`,
			)
			.run(
				draft.prompt.trim(),
				draft.at,
				draft.repeat,
				scope.person,
				scope.session,
				id,
				before.at,
				before.status,
				before.prompt,
				before.repeat,
				before.last,
			);
		if (!result.changes) throw invalid("args", "Task changed. Refresh and try again.");
	}
	list({ person, session }: Scope) {
		return this.db
			.prepare("SELECT id,prompt,at,repeat,status,last,result FROM jobs WHERE person=? AND session=? ORDER BY at")
			.all(person, session) as Task[];
	}
	add(scope: Scope, draft: Draft, now: number) {
		if (!draft.prompt.trim() || draft.at <= now) throw invalid("args", "Enter a prompt and a future date.");
		if (this.list(scope).length >= 100) throw invalid("args", "Delete an old task first (100 maximum).");
		this.db
			.prepare("INSERT INTO jobs VALUES(?,?,?,?,?,?,'active',0,'')")
			.run(randomUUID(), scope.person, scope.session, draft.prompt.trim(), draft.at, draft.repeat);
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
	async tick(now: number, send: (job: Job) => Promise<void>) {
		// Claim before any await. Never blindly retry a delivery with unknown outcome.
		const job = this.db
			.prepare(
				`UPDATE jobs SET status='sending',last=? WHERE id=(SELECT id FROM jobs WHERE status='active' AND at<=? ORDER BY at LIMIT 1) RETURNING *`,
			)
			.get(now, now) as Job | undefined;
		if (!job) return;
		try {
			await send(job);
		} catch {
			this.db
				.prepare(
					"UPDATE jobs SET status='failed',result='Delivery not confirmed. Check session access and transcript.' WHERE id=?",
				)
				.run(job.id);
			return;
		}
		this.db
			.prepare("UPDATE jobs SET status=?,at=?,result='Sent to Pi' WHERE id=?")
			.run(job.repeat === "once" ? "done" : "active", next(job.at, job.repeat, now), job.id);
	}
}
