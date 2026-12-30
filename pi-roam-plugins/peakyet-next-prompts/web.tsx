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

export default defineFacet((_host, self) => {
	registerSettings(self);
	composerPart(self, { slot: "below", part: extension.id("chips"), component: NextPrompts });
});
function NextPrompts({ where, ...actions }: ComposerButtonProps) {
	const { session, conversation } = where;
	if (!session || !conversation) return null;
	return (
		<ConversationPrompts
			key={`${session}/${conversation}`}
			session={session}
			conversation={conversation}
			{...actions}
		/>
	);
}

type ScopedProps = Pick<ComposerButtonProps, "insert" | "focus"> & {
	readonly session: NonNullable<ComposerButtonProps["where"]["session"]>;
	readonly conversation: NonNullable<ComposerButtonProps["where"]["conversation"]>;
};
const read = ["view"] as const;
function ConversationPrompts({ session, conversation, insert, focus }: ScopedProps) {
	const hold = useHeld(AgentConversation, { session, conversation }, read);
	const answer = latest(hold.kind === "ready" ? hold.held.data.view : undefined);
	const results = useHeld(Insights, answer?.text ? { session } : undefined, recent);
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
	const actions = Composer.useActions();
	const quickSent = useRef(false);
	useEffect(() => {
		// Once the draft is back (e.g. a refused send), clearing it allows another quick send.
		if (!empty) quickSent.current = false;
	}, [empty]);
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
	const source =
		phase === "ready"
			? (insight?.source ?? "Model suggestion")
			: `Local suggestion · ${insight?.source ?? (phase === "pending" ? "helper still pending" : "no saved helper result")}`;
	const edit = (item: string) => {
		if (actions.getValue().length !== 0) return;
		insert(item);
		focus();
	};
	return (
		<AboveComposer>
			{items.map((item) => (
				<button
					key={item}
					title={`${source}\nClick to send · Right-click to edit`}
					aria-description="Click to send now. Right-click or press Enter or Space to edit."
					type="button"
					className={styles.chip}
					onClick={(event) => {
						if (event.button !== 0) return;
						// Keep keyboard and assistive-technology activation safe for reviewing a draft.
						if (event.detail === 0) {
							edit(item);
							return;
						}
						// The draft can change before the chips unmount. Never send pre-existing text or attachments.
						if (quickSent.current || actions.getValue().length !== 0 || !actions.insert(item)) return;
						// Submit through this composer and block repeats before the conversation updates.
						quickSent.current = true;
						actions.submit(event.nativeEvent);
					}}
					onContextMenu={(event) => {
						event.preventDefault();
						event.stopPropagation();
						edit(item);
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
