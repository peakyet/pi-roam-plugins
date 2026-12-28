/** UTF-16 offsets refer to the rendered block, not to the Markdown source. */
export type Passage = { block: number; start: number; end: number };
export type Block = { text: string; emphasis?: readonly number[] };

const caution =
	/\b(?:caveat|limitation|warning|blocked|blocker|failed|missing|unavailable|unsupported|unverified|untested|unable|cannot|must not|not (?:yet|available|tested|supported|verified|included)|still (?:need\w*|requires?|open|pending)|only works|won['’]t|couldn['’]t|can['’]t|didn['’]t (?:test|verify)|will (?:delete|overwrite|lose))\b|注意|限制|未能|无法|不能|尚未|不支持|不可用|仍需|失败|风险|警告|未验证|没有测试|会丢失/iu;
const advice =
	/\b(?:recommend(?:ation|ed)?|should|must|need to|make sure|important|next step|bottom line|key (?:point|takeaway|difference)|in short|to (?:fix|resolve|enable)|best (?:option|choice)|root cause|the (?:fix|problem|reason) is)\b|建议|关键|结论|重点|应该|需要|必须|根本原因|最好|下一步|要点/iu;
const outcome =
	/^(?:(?:I|we)(?:['’]ve| have)? )?(?:built|created|implemented|added|fixed|resolved|changed|updated|installed|enabled|removed|completed|deployed|found|verified|saved|wrote|made)\b|\b(?:is now|are now|is ready|was caused by|tests? passed|checks passed)\b|已(?:经|完成|添加|创建|实现|修复|安装|更新|启用|解决)|通过了|原因是/iu;
const filler =
	/^(?:sure|of course|great question|here(?:'s| is| are)|thanks|let me|happy to|you['’]re welcome|if you (?:want|like)|I can also)\b|^(?:当然|好的|如果你|没问题)/iu;
const han = /\p{Script=Han}/u;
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

/** Favor one result and one distinct warning, not every sentence that sounds important. */
export function choose(blocks: readonly Block[]): Passage[] {
	const candidates: (Passage & { score: number; warning: boolean; value: string })[] = [];
	let length = 0;
	for (const [block, { text, emphasis }] of blocks.entries()) {
		for (const { raw, at } of sentences(text)) {
			const value = raw.trim();
			// Short openers ("Yes.") are not candidates and must not consume the lead bonus.
			const lead = candidates.length === 0;
			length += value.length;
			const chinese = han.test(value);
			if (
				value.length < (chinese ? 5 : 14) ||
				value.length > (chinese ? 125 : 260) ||
				/[:：]$/u.test(value) ||
				!/\p{L}/u.test(value)
			)
				continue;
			const start = at + raw.indexOf(value),
				end = start + value.length;
			const warning = caution.test(value);
			const bold = emphasis?.some((i) => i >= start && i < end);
			const score =
				(warning ? 10 : 0) +
				(lead ? 4 : 0) +
				(advice.test(value) ? 6 : 0) +
				(outcome.test(value) ? 6 : 0) +
				(bold ? (emphasis?.includes(start) ? 5 : 3) : 0) -
				(filler.test(value) ? 8 : 0) -
				(value.length > (chinese ? 80 : 175) ? 2 : 0);
			candidates.push({ block, start, end, score, warning, value });
		}
	}
	if (candidates.length < 2) return [];
	const ranked = candidates.sort((a, b) => b.score - a.score);
	const first = ranked[0];
	if (!first || first.score < 4) return [];
	const picked = [first];
	if (candidates.length >= 3) {
		const second = ranked.find(
			(c) =>
				c !== first &&
				c.score >= 5 &&
				c.value !== first.value &&
				c.warning !== first.warning &&
				first.value.length + c.value.length <= length * 0.65,
		);
		if (second) picked.push(second);
	}
	return picked
		.sort((a, b) => a.block - b.block || a.start - b.start)
		.map(({ block, start, end }) => ({ block, start, end }));
}

/** Locate worker-selected quotes in rendered prose. Normalize punctuation and spacing
 * without losing the original UTF-16 coordinates of the highlight. */
export function selected(blocks: readonly Block[], quotes: readonly string[] | undefined): Passage[] {
	if (!quotes?.length) return choose(blocks);
	const ranges: Passage[] = [];
	// Model selections have already been bounded and deduplicated by the worker.
	for (const quote of quotes) {
		const target = quote.replace(/[\s*_~`]/gu, "");
		if (!target) continue;
		for (const [block, { text }] of blocks.entries()) {
			const positions: number[] = [];
			let plain = "";
			for (let i = 0; i < text.length; i++) {
				const unit = text.charAt(i);
				if (/[\s*_~`]/u.test(unit)) continue;
				positions.push(i);
				plain += unit;
			}
			const index = plain.indexOf(target);
			if (index < 0) continue;
			const start = positions[index];
			const last = positions[index + target.length - 1];
			if (start !== undefined && last !== undefined) ranges.push({ block, start, end: last + 1 });
			break;
		}
	}
	return ranges.length ? ranges : choose(blocks);
}
