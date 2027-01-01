// The inline artifacts plugin on the page: the inline artifact view (`InlineArtifact`), which draws a widget or a
// document with its own kind's existing view through `ThingPart` (or a short unavailable note), and the show tool's
// standalone card (placement Option A): a done show call's row reads the arguments the transcript stored and draws one
// InlineArtifact per thing it named. No pane is opened and nothing else in the transcript is replaced.

import { defineFacet, type ThingId, Translations, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, locatedThing, ThingPart, useLocate, useMessages } from "@earendil-works/pi-roam/v1/web";
import {
	type CardCall,
	type ItemCall,
	type Label,
	type ToolCard,
	toolCard,
} from "@earendil-works/pi-roam/v1/web/transcript";
import styles from "./inline.module.css";
import { messages } from "./messages.ts";
import { type ArtifactKind, artifactKindOf, isArtifactKind, SHOW_TOOL, VIEW_OF } from "./own.ts";

export default defineFacet((_host, self) => {
	toolCard(self, SHOW_TOOL, SHOW_CARD);
	self.contribute(Translations, messages.translations);
});

/** One thing the show call named, as the transcript stored its arguments. */
type Chosen = { readonly thing: ThingId; readonly kind: ArtifactKind };

/**
 * A widget or document drawn in place, live, as the reader sees it: its kind's built-in view embedded with `ThingPart`.
 * A deleted, hidden or unreadable artifact shows a short unavailable note; a failed locate shows the page's error line.
 */
export function InlineArtifact({ workspace, thing }: { readonly workspace: WorkspaceId; readonly thing: ThingId }) {
	const { t } = useMessages(messages);
	const located = useLocate({ kind: "thing", workspace, thing });
	if (located.kind === "loading") return null;
	if (located.kind === "failed") return <ErrorLine text={located.error} />;
	const row = located.kind === "ready" ? locatedThing(located) : undefined;
	const kind = row === undefined || !row.letIn || row.hidden ? undefined : artifactKindOf(row.kind);
	if (row === undefined || kind === undefined) {
		return (
			<p className={styles.note} data-inline-artifact-unavailable="">
				{t("unavailable")}
			</p>
		);
	}
	return (
		<section
			aria-label={row.name}
			className={`${styles.artifact} ${styles[kind]}`}
			data-inline-artifact={kind}
			data-inline-artifact-id={thing}
		>
			<ThingPart workspace={workspace} thing={thing} part={VIEW_OF[kind]} />
		</section>
	);
}

/** The show tool's card in the transcript. */
export const SHOW_CARD: ToolCard = {
	describe: (call) => shownLabel(call, "cardShown"),
	running: (call) => shownLabel(call, "cardShowing"),
	summary: (count, place) => ({ message: messages.message("cardSummary", count, place), count }),
	// Nothing for the reader after the call: its row itself draws the artifacts.
	hasResult: () => false,
	standalone: true,
	item: ({ call }) => <ShownArtifacts call={call} />,
};

/** The card's words: "Shown" or "Showing", with how many artifacts the call names when its arguments are whole. */
function shownLabel(call: CardCall, verb: "cardShown" | "cardShowing"): Label {
	const count = chosenOf(call).length;
	return {
		kind: "tool",
		verb: messages.message(verb),
		...(count === 0 ? {} : { extra: messages.message("cardCount", count) }),
	};
}

/** The things a stored call names: read from the model's arguments, a trust boundary, so every field is checked. */
function chosenOf(call: Pick<CardCall, "args">): readonly Chosen[] {
	if (call.args.kind !== "object") return [];
	const raw = call.args.value.things;
	if (!Array.isArray(raw)) return [];
	const chosen: Chosen[] = [];
	for (const item of raw) {
		if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
		const { thing, kind } = item as { readonly thing?: unknown; readonly kind?: unknown };
		if (typeof thing !== "string" || !isArtifactKind(kind)) continue;
		if (chosen.some((entry) => entry.thing === thing)) continue;
		chosen.push({ thing: thing as ThingId, kind });
	}
	return chosen;
}

/** A done show call's row: one inline artifact per thing the call named. */
function ShownArtifacts({ call }: { readonly call: ItemCall }) {
	const chosen = chosenOf(call);
	if (chosen.length === 0) return null;
	return (
		<div className={styles.items} data-inline-artifacts="">
			{chosen.map(({ thing }) => (
				<InlineArtifact key={thing} workspace={call.session} thing={thing} />
			))}
		</div>
	);
}
