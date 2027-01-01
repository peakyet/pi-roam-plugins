// The plugin's texts people read: the Archive button on a session row; the Archive fold's delete button, the confirm
// and its outcome; and the leftovers button that removes the uploads and scratch folders of deleted sessions.

import { formatNumber } from "@earendil-works/pi-roam/v1";
import { sessionKeeperPlugin } from "./plugin.ts";

export const messages = sessionKeeperPlugin.messages({
	en: {
		archive: "Archive",
		deleteAll: "Delete all archived sessions",
		confirmTitle: (count: number) =>
			`Delete ${formatNumber(count)} archived ${count === 1 ? "session" : "sessions"}?`,
		confirmText: "They are removed for good: their workers, their data and their transcripts. This can't be undone.",
		blockedNote: (count: number) =>
			`${formatNumber(count)} more stay archived: bulk deletion requires Move and an installed workspace kind where they live.`,
		confirmAct: "Delete all",
		nothing: "No archived sessions here you may delete.",
		cleanLeftovers: "Clean up leftovers of deleted sessions",
		leftoversTitle: (count: number) =>
			`Delete ${formatNumber(count)} leftover ${count === 1 ? "folder" : "folders"}?`,
		leftoversText: (size: string) =>
			`Pictures and files of sessions that no longer exist (${size}). This can't be undone.`,
		leftoversAct: "Delete leftovers",
		leftoversFailed: (count: number) =>
			count === 1 ? "1 folder couldn't be removed." : `${formatNumber(count)} folders couldn't be removed.`,
	},
	de: {
		archive: "Archivieren",
		deleteAll: "Alle archivierten Sitzungen löschen",
		confirmTitle: (count: number) =>
			`${formatNumber(count)} archivierte ${count === 1 ? "Sitzung" : "Sitzungen"} löschen?`,
		confirmText:
			"Sie werden endgültig entfernt: ihre Worker, ihre Daten und ihre Transkripte. Das lässt sich nicht rückgängig machen.",
		blockedNote: (count: number) =>
			`${formatNumber(count)} weitere bleiben archiviert: Zum Sammellöschen brauchst du dort die Move-Berechtigung und einen installierten Arbeitsbereichstyp.`,
		confirmAct: "Alle löschen",
		nothing: "Keine archivierten Sitzungen hier, die du löschen darfst.",
		cleanLeftovers: "Reste gelöschter Sitzungen aufräumen",
		leftoversTitle: (count: number) =>
			count === 1
				? "1 übrig gebliebenen Ordner löschen?"
				: `${formatNumber(count)} übrig gebliebene Ordner löschen?`,
		leftoversText: (size: string) =>
			`Bilder und Dateien von Sitzungen, die es nicht mehr gibt (${size}). Das lässt sich nicht rückgängig machen.`,
		leftoversAct: "Reste löschen",
		leftoversFailed: (count: number) =>
			count === 1
				? "1 Ordner konnte nicht entfernt werden."
				: `${formatNumber(count)} Ordner konnten nicht entfernt werden.`,
	},
});
