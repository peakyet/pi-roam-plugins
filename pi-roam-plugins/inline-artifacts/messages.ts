// The plugin's texts people read: the unavailable note in an old turn and the show tool's card words.

import { formatNumber } from "@earendil-works/pi-roam/v1";
import { inlineArtifactsPlugin } from "./plugin.ts";

/** The inline artifacts plugin's texts, by key. */
export const messages = inlineArtifactsPlugin.messages({
	en: {
		unavailable: "This artifact is no longer available.",
		cardShown: "Shown",
		cardShowing: "Showing",
		cardCount: (count: number) => `${formatNumber(count)} in the conversation`,
		cardSummary: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Shown" : "shown"} in the conversation`
				: `${place === "first" ? "Shown" : "shown"} ${formatNumber(count)} times in the conversation`,
	},
});
