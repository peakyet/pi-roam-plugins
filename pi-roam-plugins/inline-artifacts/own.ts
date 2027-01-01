// What the inline artifacts plugin's facets share: the show tool's installed name and code-mode namespace, the built-in
// widget and document kinds and their view ids, and the arguments the agent's `show` tool takes.

import { agentKind, agentTool, arr, described, obj, oneOf, type Static, ThingId } from "@earendil-works/pi-roam/v1";
import { inlineArtifactsPlugin } from "./plugin.ts";

/** The agent's `show` tool, as code-mode installs and the transcript records it: `inline__artifacts__show`. */
export const SHOW_TOOL = agentTool(inlineArtifactsPlugin.name, "show");

/** The code-mode namespace the show tool is listed under. */
export const SHOW_NAMESPACE = agentKind(inlineArtifactsPlugin.name);

/** The built-in widget kind (`pi.html-widgets.widget`). */
export const WIDGET_KIND = "pi.html-widgets.widget";

/** The built-in document kind (`pi.markdown-documents.document`). */
export const DOCUMENT_KIND = "pi.markdown-documents.document";

/** The kind of an inline artifact, as the show tool takes it. */
export const ARTIFACT_KINDS = ["widget", "document"] as const;

/** The kind of an inline artifact. */
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];

/** Whether `value` names an inline artifact kind the show tool takes. */
export function isArtifactKind(value: unknown): value is ArtifactKind {
	return value === "widget" || value === "document";
}

/** The view a kind registers in its thing page (`ThingPart`'s `part`), by inline artifact kind. */
export const VIEW_OF: Readonly<Record<ArtifactKind, string>> = {
	widget: WIDGET_KIND,
	document: DOCUMENT_KIND,
};

/** The inline artifact kind a located row's kind name is, or `undefined` for any other kind. */
export function artifactKindOf(kind: string): ArtifactKind | undefined {
	if (kind === WIDGET_KIND) return "widget";
	if (kind === DOCUMENT_KIND) return "document";
	return undefined;
}

/** How many artifacts one show call may name: the agent passes only the most important ones. */
export const SHOW_MAX = 8;

/** One artifact the agent chose to show in the conversation: its id and kind. */
export const ShownThing = obj({
	thing: described(
		ThingId,
		"The widget's or document's id: from its make tool's answer or pi__things__workspace__things.",
	),
	kind: described(oneOf(...ARTIFACT_KINDS), "`widget` for an HTML widget, `document` for a Markdown document."),
});

/** One artifact the agent chose to show (see `ShownThing`). */
export type ShownThing = Static<typeof ShownThing>;

/** The show tool's arguments: the artifacts to show, most important first. */
export const ShowArgs = obj({
	things: described(
		arr(ShownThing, { min: 1, max: SHOW_MAX }),
		"The artifacts to show in the conversation, most important first.",
	),
});

/** The show tool's arguments (see `ShowArgs`). */
export type ShowArgs = Static<typeof ShowArgs>;
