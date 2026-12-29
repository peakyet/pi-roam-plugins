import { Composer } from "@earendil-works/elanor-react";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./chips.module.css";
import { type Insight, Insights } from "./contract.ts";
import { extension } from "./plugin.ts";
import { latest, suggest } from "./prompts.ts";
import { registerSettings } from "./settings-view.tsx";
import { useReplyHelpers } from "./web-scope.ts";

export default defineFacet((_host, self) => {
	registerSettings(self);
	composerPart(self, { slot: "below", part: extension.id("chips"), component: NextPrompts });
});
function NextPrompts({ where, ...actions }: ComposerButtonProps) {
	const { session, conversation } = where;
	if (!session || !conversation) return null;
	return (
		<ScopedPrompts key={`${session}/${conversation}`} session={session} conversation={conversation} {...actions} />
	);
}

type ScopedProps = Pick<ComposerButtonProps, "insert" | "focus"> & {
	readonly session: NonNullable<ComposerButtonProps["where"]["session"]>;
	readonly conversation: NonNullable<ComposerButtonProps["where"]["conversation"]>;
};
function ScopedPrompts(props: ScopedProps) {
	return useReplyHelpers(props.session, props.conversation) ? <ConversationPrompts {...props} /> : null;
}

const read = ["view"] as const;
function ConversationPrompts({ session, conversation, insert, focus }: ScopedProps) {
	const hold = useHeld(AgentConversation, { session, conversation }, read);
	const answer = latest(hold.kind === "ready" ? hold.held.data.view : undefined);
	const results = useHeld(Insights, { session }, recent);
	if (!answer?.text) return null;
	const insight =
		results.kind === "ready"
			? results.held.data.recent.find((r) => r.entry === answer.entry && r.conversation === conversation)
			: undefined;
	return <Choices key={answer.entry} answer={answer.text} insight={insight} insert={insert} focus={focus} />;
}
const recent = ["recent"] as const;

export function Choices({
	answer,
	insight,
	insert,
	focus,
}: Pick<ComposerButtonProps, "insert" | "focus"> & { answer: string; insight?: Insight | undefined }) {
	const { empty } = Composer.useStatus();
	// Allow the worker's pending notice to follow the main answer before revealing a local fallback.
	const [fallback, setFallback] = useState<string[]>();
	const phase = insight?.phase;
	useEffect(() => {
		if (phase === "ready" || phase === "pending") setFallback(undefined);
		if (phase === "ready") return;
		const timeout = setTimeout(
			() => setFallback(suggest(answer)),
			phase === "pending" ? 92000 : phase === "fallback" ? 0 : 400,
		);
		return () => clearTimeout(timeout);
	}, [answer, phase]);
	const items = insight?.phase === "ready" ? insight.suggestions : fallback;
	if (!empty || !items?.length) return null;
	return (
		<AboveComposer>
			{items.map((item) => (
				<button
					key={item}
					title={
						phase === "ready"
							? (insight?.source ?? "Model suggestion")
							: `Local suggestion · ${insight?.source ?? (phase === "pending" ? "helper still pending" : "no saved helper result")}`
					}
					type="button"
					className={styles.chip}
					onClick={() => {
						insert(item);
						focus();
					}}
				>
					<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
						<circle cx="10" cy="10" r="10" fill="currentColor" />
						<path
							d="M10 15V5m-4 4 4-4 4 4"
							fill="none"
							strokeWidth="1.6"
							strokeLinecap="round"
							strokeLinejoin="round"
						/>
					</svg>
					<span dir="auto">{item}</span>
				</button>
			))}
		</AboveComposer>
	);
}

/** Roam exposes the below slot, but no above slot. Portal only our chips before
 * this slot's own panel, keeping keyboard order and other plugins intact. */
function AboveComposer({ children }: { children: ReactNode }) {
	const anchor = useRef<HTMLSpanElement>(null);
	const [target, setTarget] = useState<HTMLDivElement>();
	useLayoutEffect(() => {
		const slot = anchor.current?.closest("[data-composer-below]");
		const panel = slot?.previousElementSibling;
		if (!panel?.matches("[data-composer]")) return;
		const row = panel.ownerDocument.createElement("div");
		row.className = styles.row;
		row.dataset.nextPrompts = "";
		panel.before(row);
		setTarget(row);
		return () => row.remove();
	}, []);
	return (
		<>
			<span hidden className={styles.anchor} ref={anchor} />
			{target && createPortal(children, target)}
		</>
	);
}
