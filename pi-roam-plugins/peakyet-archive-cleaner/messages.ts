// The plugin's texts people read: the Archive fold's delete button, the confirm and its outcome.

import { formatNumber } from "@earendil-works/pi-roam/v1";
import { archiveCleanerPlugin } from "./plugin.ts";

export const messages = archiveCleanerPlugin.messages({
	en: {
		deleteAll: "Delete all archived sessions",
		confirmTitle: (count: number) =>
			`Delete ${formatNumber(count)} archived ${count === 1 ? "session" : "sessions"}?`,
		confirmText: "They are removed for good: their workers, their data and their transcripts. This can't be undone.",
		blockedNote: (count: number) =>
			`${formatNumber(count)} more stay archived: you may not delete them here (you need Move where they live).`,
		confirmAct: "Delete all",
		nothing: "No archived sessions here you may delete.",
	},
	de: {
		deleteAll: "Alle archivierten Sitzungen löschen",
		confirmTitle: (count: number) =>
			`${formatNumber(count)} archivierte ${count === 1 ? "Sitzung" : "Sitzungen"} löschen?`,
		confirmText:
			"Sie werden endgültig entfernt: ihre Worker, ihre Daten und ihre Transkripte. Das lässt sich nicht rückgängig machen.",
		blockedNote: (count: number) =>
			`${formatNumber(count)} weitere bleiben archiviert: Du darfst sie hier nicht löschen (dafür brauchst du Move an ihrem Ort).`,
		confirmAct: "Alle löschen",
		nothing: "Keine archivierten Sitzungen hier, die du löschen darfst.",
	},
});
