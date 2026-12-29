/** UTF-16 offsets refer to the rendered block, not to the Markdown source. */
export type Span = { start: number; end: number };
export type Passage = Span & { block: number };
export type Block = { text: string; emphasis?: readonly Span[] };

const caution =
	/\b(?:caveat|limitation|warning|blocked|blocker|failed|missing|unavailable|unsupported|unverified|untested|unable|cannot|must not|not (?:yet|available|tested|supported|verified|included)|no (?:rollback|backups?|offline access)|still (?:need\w*|requires?|open|pending)|only works|won['’]t|couldn['’]t|can['’]t|didn['’]t (?:test|verify)|will (?:delete|overwrite|lose))\b|注意|限制|未能|无法|不能|尚未|不支持|不可用|仍需|失败|风险|警告|未验证|没有测试|会丢失/iu;
const advice =
	/\b(?:recommend(?:ation|ed)?|should|must|need to|make sure|next step|bottom line|key (?:point|takeaway|difference)|in short|to (?:fix|resolve|enable)|best (?:option|choice)|root cause|the (?:fix|problem|reason) is)\b|建议|关键|结论|重点|应该|需要|必须|根本原因|最好|下一步|要点/iu;
const outcome =
	/^(?:(?:I|we)(?:['’]ve| have)? )?(?:built|created|implemented|added|fixed|resolved|changed|updated|installed|enabled|removed|completed|deployed|found|verified|saved|wrote|made)\b|\b(?:is now|are now|is ready|was caused by|tests? passed|checks passed)\b|已(?:经|完成|添加|创建|实现|修复|安装|更新|启用|解决|上线)|通过了|原因是/iu;
const filler =
	/^(?:(?:sure|of course)(?:,? happy to help)?|happy to help|great question|thanks(?: for asking)?|you['’]re welcome|let me know(?: if you have (?:any )?questions)?|here(?:['’]s| is) (?:the )?(?:current )?(?:status|progress|update)|当然|好的|没问题)[.!?。！？]*$/iu;
const acknowledgement =
	/^(?:yes|no|ok(?:ay)?|done|all done|fixed|blocked|noted|understood|got it|是的|不是|收到|明白|完成了)[.!?。！？]*$/iu;
const status = [
	/^(?:i|we)(?:['’](?:ve|m|re)| have| am| are)? (?:just )?(?:checked|reviewed|finished|fixed|made progress(?: on)?|(?:still )?working on) (?:it|this|that|the (?:current )?(?:progress|status|work|changes|task))[.!?]*$/iu,
	/^(?:it|this|that|(?:the )?(?:work|plan|task|update|implementation|fix|changes?)) (?:is |are )?(?:still )?(?:in progress|underway|ongoing)[.!?]*$/iu,
	/^(?:i|we)(?:['’]ll| will) (?:keep you posted|(?:send|share|post) an update|follow up)(?: when (?:it['’]s (?:done|ready)|the (?:work|checks|tests) (?:finish|complete)))?[.!?]*$/iu,
	/^(?:正在(?:处理|进行|跟进)(?:中)?|(?:我|我们)还在(?:处理|跟进)(?:这件事)?)[。！？]*$/u,
];
const reference =
	/^(?:these|those|they|this|that|it) (?:are|is) (?:two )?(?:separate|different|the same) (?:things|items|options|cases|(?:model )?settings)[.!?]*$/iu;
const label = /^(?:summary|status|details|results?|next steps?|conclusion|总结|状态|详情|结果|下一步)[.!?。！？]*$/iu;
const weak = [filler, acknowledgement, reference, label, ...status];
const han = /\p{Script=Han}/gu;
const splitter =
	typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "sentence" }) : undefined;

function* sentences(text: string) {
	for (const line of text.matchAll(/[^\n]+/gu)) {
		if (splitter) {
			for (const part of splitter.segment(line[0])) yield { raw: part.segment, at: line.index + part.index };
		} else {
			for (const part of line[0].matchAll(/.+?(?:[.!?](?=\s|$)|[。！？]|$)/gu))
				yield { raw: part[0], at: line.index + part.index };
		}
	}
}

const normalize = (text: string) => text.replace(/\s+/gu, " ").trim();
// Older quotes were compared without Markdown delimiters. Prefer a literal
// match, particularly when the rendered sentence contains inline code.
const legacyKey = (text: string) => normalize(text.replace(/[*_~`]/gu, ""));
const sizeOf = (text: string) => Array.from(text.replace(/\s/gu, "")).length;

type Candidate = Passage & {
	value: string;
	size: number;
	boldSize: number;
};
type Ranked = Candidate & {
	eligible: boolean;
	strong: boolean;
	warning: boolean;
	score: number;
};

function inventory(blocks: readonly Block[]) {
	const candidates: Candidate[] = [];
	let size = 0;
	for (const [block, { text, emphasis = [] }] of blocks.entries()) {
		let boldIndex = 0;
		for (const { raw, at } of sentences(text)) {
			const slice = raw.trim();
			const value = normalize(slice);
			if (!/[\p{L}\p{N}]/u.test(value)) continue;
			const start = at + raw.indexOf(slice);
			const end = start + slice.length;
			const count = sizeOf(value);
			size += count;
			while (emphasis[boldIndex] && emphasis[boldIndex].end <= start) boldIndex++;
			let boldSize = 0;
			for (let i = boldIndex; i < emphasis.length && emphasis[i].start < end; i++) {
				const span = emphasis[i];
				boldSize += sizeOf(text.slice(Math.max(start, span.start), Math.min(end, span.end)));
			}
			candidates.push({ block, start, end, value, size: count, boldSize });
		}
	}
	return { candidates, size };
}

type Inventory = ReturnType<typeof inventory>;

function duplicate(a: Ranked, b: Ranked) {
	// Keep negative/conditional caveats separate, and don't conflate changed quantities.
	if (a.warning !== b.warning || (a.value.match(/\p{N}+/gu) ?? []).join() !== (b.value.match(/\p{N}+/gu) ?? []).join())
		return false;
	const terms = (value: string) =>
		(value.toLowerCase().match(/\p{Script=Han}|[\p{L}\p{N}]+/gu) ?? []).filter(
			(word) => !/^(?:a|an|the)$/u.test(word),
		);
	const first = terms(a.value);
	const second = terms(b.value);
	if (first.join(" ") === second.join(" ")) return true;
	const left = new Set(first);
	const right = new Set(second);
	const overlap = [...left].filter((word) => right.has(word)).length;
	return overlap >= 5 && overlap / (left.size + right.size - overlap) >= 0.8;
}

function sparse({ candidates, size }: Inventory, ranked: readonly Ranked[], local: boolean): Passage[] {
	const count = candidates.length;
	if (count < 2) return [];
	// Measure both the number of stops for the reader and the amount of paint.
	const ceiling = count <= 5 ? 1 : count <= 11 ? 2 : count >= 24 && size >= 900 ? 5 : 3;
	const cap = local ? Math.min(2, ceiling) : ceiling;
	const budget = count <= 3 ? Math.min(80, Math.floor(size * 0.4)) : Math.min(360, Math.floor(size * 0.3));
	const picked: Ranked[] = [];
	let covered = 0;
	for (const next of ranked) {
		if (picked.length >= cap) break;
		if (!next.eligible || covered + next.size > budget) continue;
		if (picked.some((prev) => (local && prev.warning === next.warning) || duplicate(prev, next))) continue;
		picked.push(next);
		covered += next.size;
	}
	return picked
		.sort((a, b) => a.block - b.block || a.start - b.start)
		.map(({ block, start, end }) => ({ block, start, end }));
}

function localSelection(prose: Inventory) {
	// Stable sorting keeps lead position as a tie-break, not a reason to paint.
	const ranked = prose.candidates
		.map(rank)
		.filter((candidate) => candidate.strong)
		.sort((a, b) => b.score - a.score);
	return sparse(prose, ranked, true);
}

export function choose(blocks: readonly Block[]): Passage[] {
	return localSelection(inventory(blocks));
}

function index(candidates: readonly Candidate[], keyOf: (value: string) => string) {
	const byText = new Map<string, Candidate | null>();
	for (const candidate of candidates) {
		const key = keyOf(candidate.value);
		if (key) byText.set(key, byText.has(key) ? null : candidate);
	}
	return byText;
}

/** Use the same display policy for hot and saved quotes. If all mapped choices
 * fail the policy, leave the answer alone rather than padding with local text. */
export function selected(blocks: readonly Block[], quotes: readonly string[] | undefined): Passage[] {
	const prose = inventory(blocks);
	if (!quotes?.length) return localSelection(prose);
	const exact = index(prose.candidates, (value) => value);
	let legacy: ReturnType<typeof index> | undefined;
	const matched: Candidate[] = [];
	for (const quote of quotes) {
		let candidate = exact.get(normalize(quote));
		if (candidate === undefined) {
			legacy ??= index(prose.candidates, legacyKey);
			candidate = legacy.get(legacyKey(quote));
		}
		if (candidate && !matched.includes(candidate)) matched.push(candidate);
	}
	return matched.length ? sparse(prose, matched.map(rank), false) : localSelection(prose);
}

// A mapped helper selection needs policy checks only for the proposed sentences.
function rank(candidate: Candidate): Ranked {
	const { value, size: count, boldSize } = candidate;
	const chinese = (value.match(han)?.length ?? 0) >= count / 3;
	const eligible =
		/\p{L}/u.test(value) &&
		count <= (chinese ? 125 : 260) &&
		!/[:：]$/u.test(value) &&
		!weak.some((pattern) => pattern.test(value));
	const warning = eligible && caution.test(value);
	const recommended = eligible && advice.test(value);
	const result = eligible && outcome.test(value);
	const prominent = count >= (chinese ? 8 : 20) && boldSize / count >= 0.8;
	const strong = eligible && (warning || recommended || result || prominent);
	const score = (warning ? 10 : 0) + (recommended || result ? 6 : 0) + (boldSize ? 2 : 0);
	return { ...candidate, eligible, strong, warning, score };
}
