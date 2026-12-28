import { defineFacet, type SessionId } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, useHeld } from "@earendil-works/pi-roam/v1/web";
import { AnswerFoot, type AnswerFootProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { Insights } from "peakyet-next-prompts/contract";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { selected } from "./rank.ts";
import "./lens.module.css";

const recent = ["recent"] as const;
const name = "peakyet-reading-lens";
export default defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(AnswerFoot, LensFoot, { replaces: true })]);
});

/** The footer mounts only once the final answer's last letter has appeared. */
function LensFoot(props: AnswerFootProps) {
	const marker = useRef<HTMLSpanElement>(null);
	const { answer, BuiltIn } = props;
	// AnswerFoot exposes only an answer key. Resolve the host session from its enclosing
	// Pi Roam transcript, not the active tab (split panes can show several sessions).
	const [scope, setScope] = useState<{ session: SessionId; conversation: string }>();
	useLayoutEffect(() => {
		const transcript = marker.current?.closest<HTMLElement>("[data-transcript]");
		const host = transcript?.closest<HTMLElement>("[data-coding-session],[data-transcript-session]");
		const session = host?.dataset.codingSession ?? host?.dataset.transcriptSession;
		const conversation = transcript?.dataset.transcript;
		if (session && conversation) setScope({ session: session as SessionId, conversation });
	}, []);
	const results = useHeld(Insights, scope ? { session: scope.session } : undefined, recent);
	const hit =
		results.kind === "ready"
			? results.held.data.recent.find((r) => r.key === answer.key && r.conversation === scope?.conversation)
			: undefined;
	// A bad draft need not invalidate the model's independent sentence selection.
	const quotes = hit?.highlights;
	const label = hit?.phase === "pending" ? "Conversation helper: analyzing…" : hit?.source;
	const timeNode = label && props.timeNode ? <span title={label}>{props.timeNode}</span> : props.timeNode;

	useEffect(() => {
		if (!answer.markdown.trim()) return;
		const root = marker.current
			?.closest('[data-transcript-answer="final"]')
			?.querySelector("[data-transcript-markdown]");
		if (!root || !CSS.highlights || typeof Highlight === "undefined") return;
		let dispose = paint(root, quotes);
		// A path or mention can resolve into a chip after the answer is committed.
		const changes = new MutationObserver(() => {
			dispose();
			dispose = paint(root, quotes);
		});
		changes.observe(root, { childList: true, subtree: true, characterData: true });
		return () => {
			changes.disconnect();
			dispose();
		};
	}, [answer, quotes]);
	return (
		<>
			<BuiltIn {...props} timeNode={timeNode} />
			<span hidden ref={marker} />
		</>
	);
}

type Run = { node: Text; offset: number };
function readBlock(element: Element) {
	const runs: Run[] = [],
		emphasis: number[] = [];
	let text = "";
	function walk(parent: Element) {
		for (const node of parent.childNodes) {
			if (node instanceof Text) {
				if (!node.length) continue;
				runs.push({ node, offset: text.length });
				if (node.parentElement?.closest("strong,b")) emphasis.push(text.length);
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
		if (el.closest("pre,blockquote,table,details:not([open]),[hidden]")) continue;
		const block = readBlock(el);
		size += block.text.length;
		if (size > 60000 || blocks.length >= 300) break;
		blocks.push(block);
	}
	const group = CSS.highlights.get(name) ?? new Highlight();
	const ranges: Range[] = [];
	for (const { block, start, end } of selected(blocks, quotes)) {
		const runs = blocks[block]?.runs;
		const from = runs?.findLast((r) => r.offset <= start),
			to = runs?.findLast((r) => r.offset < end);
		if (!from || !to) continue;
		const range = new Range();
		range.setStart(from.node, start - from.offset);
		range.setEnd(to.node, end - to.offset);
		group.add(range);
		ranges.push(range);
	}
	if (ranges.length) CSS.highlights.set(name, group);
	return () => {
		for (const range of ranges) group.delete(range);
		if (!group.size && CSS.highlights.get(name) === group) CSS.highlights.delete(name);
	};
}
