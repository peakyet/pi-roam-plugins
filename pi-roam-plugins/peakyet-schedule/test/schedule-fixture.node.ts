import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { PersonId, SessionId } from "@earendil-works/pi-roam/v1";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";

// Only the Chromium case server's database; fixtures never become due.
export async function seedScheduleHistory(person: PersonId, session: SessionId) {
	using db = new DatabaseSync(join(caseServer().dataDir, "peakyet-schedule.sqlite"));
	const insert = db.prepare(
		"INSERT INTO jobs (id, person, session, prompt, at, repeat, status, last, result) VALUES (?, ?, ?, ?, ?, ?, ?, 0, '')",
	);
	const later = Date.now() + 3600000;
	insert.run(`completed-${session}`, person, session, "Completed fixture", later, "once", "done");
	insert.run(`upcoming-${session}`, person, session, "Upcoming fixture", later, "daily", "active");
}

export async function deleteScheduleFixtures(session: SessionId) {
	using db = new DatabaseSync(join(caseServer().dataDir, "peakyet-schedule.sqlite"));
	db.prepare("DELETE FROM jobs WHERE id IN (?, ?)").run(`completed-${session}`, `upcoming-${session}`);
}

export async function seedThreadTask(person: PersonId, session: SessionId) {
	using db = new DatabaseSync(join(caseServer().dataDir, "peakyet-schedule.sqlite"));
	const insert = db.prepare(
		"INSERT INTO jobs (id, person, session, prompt, at, repeat, status, last, result, thread) VALUES (?, ?, ?, ?, ?, ?, ?, 0, '', ?)",
	);
	insert.run(
		`thread-${session}`,
		person,
		session,
		"Thread fixture",
		Date.now() + 3600000,
		"once",
		"active",
		"reviewer",
	);
}

export async function deleteThreadTask(session: SessionId) {
	using db = new DatabaseSync(join(caseServer().dataDir, "peakyet-schedule.sqlite"));
	db.prepare("DELETE FROM jobs WHERE id = ?").run(`thread-${session}`);
}
