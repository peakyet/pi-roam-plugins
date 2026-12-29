import { defineFacet, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { Components, componentOf, useHeld } from "@earendil-works/pi-roam/v1/web";
import { AnswerFoot, type AnswerFootProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { Insights, SavedHighlights } from "peakyet-next-prompts/contract";
import { useReplyHelpers } from "peakyet-next-prompts/web-scope";
import { type RefObject, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type Span, selected } from "./rank.ts";
import { savedQuotes } from "./saved-quotes.ts";
import "./lens.module.css";

const stored = ["positions"] as const;
const recent = ["recent"] as const;
const name = "peakyet-reading-lens";
export default defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(AnswerFoot, LensFoot, { replaces: true })]);
});

type Scope = { readonly session: SessionId; readonly conversation: ConversationKey };
type Marker = RefObject<HTMLSpanElement | null>;

/** The footer mounts only once the final answer's last letter has appeared. */
function LensFoot(props: AnswerFootProps) {
	const marker = useRef<HTMLSpanElement>(null);
	const { BuiltIn } = props;
	// AnswerFoot exposes only an answer key. Resolve the host from its enclosing
	// Pi Roam transcript, not the active tab (split panes can show several sessions).
	// Pi Roam keys the enclosing transcript by session and conversation.
	const [scope, setScope] = useState<Scope | null>();
	useLayoutEffect(() => {
		const transcript = marker.current?.closest<HTMLElement>("[data-transcript]");
		const host = transcript?.closest<HTMLElement>("[data-coding-session],[data-transcript-session]");
		const session = host?.dataset.codingSession ?? host?.dataset.transcriptSession;
		const conversation = transcript?.dataset.transcript;
		setScope(
			session && conversation && /^[1-9][0-9]*$/u.test(conversation)
				? { session: session as SessionId, conversation: conversation as ConversationKey }
				: null,
		);
	}, []);
	return (
		<>
			{scope === undefined ? (
				<BuiltIn {...props} />
			) : scope === null ? (
				<ActiveLens footer={props} marker={marker} />
			) : (
				<ScopedLens footer={props} marker={marker} scope={scope} />
			)}
			<span hidden ref={marker} />
		</>
	);
}

function ScopedLens(props: { footer: AnswerFootProps; marker: Marker; scope: Scope }) {
	const { session, conversation } = props.scope;
	const { BuiltIn } = props.footer;
	return useReplyHelpers(session, conversation) ? <ActiveLens {...props} /> : <BuiltIn {...props.footer} />;
}

function ActiveLens({ footer, marker, scope }: { footer: AnswerFootProps; marker: Marker; scope?: Scope }) {
	const { answer, BuiltIn } = footer;
	const results = useHeld(Insights, scope ? { session: scope.session } : undefined, recent);
	const hit =
		results.kind === "ready"
			? results.held.data.recent.find((r) => r.key === answer.key && r.conversation === scope?.conversation)
			: undefined;
	// A bad draft need not invalidate the model's independent sentence selection.
	// The last 20 results are hot; older rows read just their own saved selections.
	const archive = useHeld(
		SavedHighlights,
		scope && results.kind === "ready" && !hit && answer.key.length <= 80 ? { ...scope, key: answer.key } : undefined,
		stored,
	);
	const positions = archive.kind === "ready" ? archive.held.data.positions : undefined;
	const quotes = useMemo(() => {
		if (hit) return hit.highlights;
		if (positions) return savedQuotes(answer.markdown, positions);
	}, [hit, positions, answer.markdown]);
	const label = hit?.phase === "pending" ? "Conversation helper: analyzing…" : hit?.source;
	const timeNode = label && footer.timeNode ? <span title={label}>{footer.timeNode}</span> : footer.timeNode;

	useLayoutEffect(() => {
		const article = marker.current?.closest('[data-transcript-answer="final"]');
		if (!article || !answer.markdown.trim() || !CSS.highlights || typeof Highlight === "undefined") return;
		// Pi can replace the Markdown container when the streamed row becomes a
		// historical one. Observe its parent and look the current body up on redraw.
		const row = article.closest("[data-row-key]");
		let dispose: (() => void) | undefined;
		let root: Element | null = null;
		const redraw = () => {
			dispose?.();
			root = article.querySelector("[data-transcript-markdown]");
			dispose = root ? paint(root, quotes) : undefined;
		};
		redraw();
		const changes = new MutationObserver((records) => {
			// Footer controls and timestamps change independently of the Markdown.
			if (
				records.some(({ target }) => root?.contains(target)) ||
				root !== article.querySelector("[data-transcript-markdown]")
			)
				redraw();
		});
		changes.observe(article, { childList: true, subtree: true, characterData: true });
		// Offscreen transcript rows use content-visibility:auto. Refresh the paint
		// when a row comes back, even when React kept the same text elements.
		const visible = (event: Event) => {
			if (event.target === row && !(event as ContentVisibilityAutoStateChangeEvent).skipped) redraw();
		};
		row?.addEventListener("contentvisibilityautostatechange", visible);
		return () => {
			changes.disconnect();
			row?.removeEventListener("contentvisibilityautostatechange", visible);
			dispose?.();
		};
	}, [answer.markdown, marker, quotes]);
	return <BuiltIn {...footer} timeNode={timeNode} />;
}

type Run = { node: Text; offset: number };
function readBlock(element: Element) {
	const runs: Run[] = [],
		emphasis: Span[] = [];
	let text = "";
	function walk(parent: Element) {
		for (const node of parent.childNodes) {
			if (node instanceof Text) {
				if (!node.length) continue;
				runs.push({ node, offset: text.length });
				if (node.parentElement?.closest("strong,b"))
					emphasis.push({ start: text.length, end: text.length + node.length });
				text += node.data;
			} else if (node instanceof Element) {
				if (node.matches('svg,[hidden],[aria-hidden="true"]')) continue;
				if (node.matches("br,ul,ol,p,pre,table,blockquote")) text += "\n";
				else walk(node);
			}
		}
	}
	walk(element);
	return { runs, text, emphasis };
}

/** Register ranges rather than wrapping text, so React, Copy, links and text selection are untouched. */
function paint(root: Element, quotes: readonly string[] | undefined) {
	const blocks = [];
	let size = 0;
	for (const el of root.querySelectorAll("p,li")) {
		if (el.closest('pre,blockquote,table,details:not([open]),[hidden],[aria-hidden="true"]')) continue;
		const block = readBlock(el);
		size += block.text.length;
		if (size > 60000 || blocks.length >= 300) break;
		blocks.push(block);
	}
	const group = CSS.highlights.get(name) ?? new Highlight();
	const ranges: StaticRange[] = [];
	for (const { block, start, end } of selected(blocks, quotes)) {
		const runs = blocks[block]?.runs;
		const from = runs?.findLast((r) => r.offset <= start),
			to = runs?.findLast((r) => r.offset < end);
		if (!from || !to) continue;
		// Live Ranges collapse to the old parent when a row moves. StaticRange
		// stays anchored to its text nodes, and redraw handles actual text edits.
		const range = new StaticRange({
			startContainer: from.node,
			startOffset: start - from.offset,
			endContainer: to.node,
			endOffset: end - to.offset,
		});
		group.add(range);
		ranges.push(range);
	}
	if (ranges.length && !CSS.highlights.has(name)) CSS.highlights.set(name, group);
	return () => {
		for (const range of ranges) group.delete(range);
		if (!group.size && CSS.highlights.get(name) === group) CSS.highlights.delete(name);
	};
}
