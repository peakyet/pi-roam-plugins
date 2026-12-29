import type { ConversationView } from "@earendil-works/pi-roam/v1/web";

/** Take only the newest completed answer. Never fall back to a previous turn, tool output or thinking. */
export function latest(value: unknown) {
	const view = value as ConversationView | undefined;
	const live = view?.docs?.["pi.live"];
	const queue = view?.docs?.["pi.inbox"]?.items;
	if (
		!view ||
		!Array.isArray(view.entries) ||
		live?.run !== undefined ||
		live?.runFailure !== undefined ||
		live?.generation !== undefined ||
		(Array.isArray(queue) && queue.length)
	)
		return;
	for (let i = view.entries.length - 1; i >= 0; i--) {
		const entry: ConversationView["entries"][number] | undefined = view.entries[i];
		const message = entry?.model?.[0];
		if (!message) continue;
		if (message.role !== "assistant" || message.stopReason !== "stop" || !Array.isArray(message.content)) return;
		if (message.content.some((p) => p.type === "toolCall")) return;
		const text = message.content
			.filter((p) => p.type === "text")
			.map((p) => p.text)
			.join("\n\n")
			.trim();
		return { entry: entry?.id, text };
	}
	return;
}

export function lastAnswer(value: unknown) {
	return latest(value)?.text ?? "";
}

export function prose(answer: string, whole = false) {
	let text = answer
		.slice(0, whole ? undefined : 24000)
		.replace(/^ {0,3}(```+|~~~+)[^\n]*\n[\s\S]*?(?:^ {0,3}\1[ \t]*$|(?![\s\S]))/gmu, " ")
		.replace(/^[ \t]*>[^\n]*/gmu, " ");
	// Neither images nor links can match without a destination opener.
	if (text.includes("](")) text = text.replace(/!\[[^\]]*\]\([^)]*\)/gu, " ").replace(/\[([^\]]+)\]\([^)]*\)/gu, "$1");
	return text.replace(/https?:\/\/\S+/gu, " ").trim();
}

/** A chip shows exactly what will be inserted. No commands, markup, invisible controls or multiline drafts. */
export function valid(s: string, maxLength = 68) {
	return (
		s.length >= 4 &&
		s.length <= maxLength &&
		/^[\p{L}\p{N}]/u.test(s) &&
		!/[\p{C}\p{Zl}\p{Zp}`<>@{}$|\\;]|:\/\//u.test(s)
	);
}

/** Extract explicit next actions, then match the outstanding work and type of answer. */
export function suggest(answer: string): string[] {
	const source = prose(answer);
	const zh = (source.match(/\p{Script=Han}/gu)?.length ?? 0) > Math.min(8, source.length / 5);
	const text = source.replace(/[*_`#]/gu, "");
	const options: string[] = [];
	const offer = (en: string, cn: string) => {
		const item = zh ? cn : en;
		if (valid(item) && !options.includes(item)) options.push(item);
	};
	if (!text) {
		if (/```|~~~/u.test(answer)) return ["Show me how to run this", "Add tests for edge cases"];
		return [];
	}
	if (text.length < (zh ? 6 : 15)) return [];
	// Prefer the assistant's concrete offers to generic suggestions.
	for (const line of text.split("\n")) {
		const action = line
			.trim()
			.match(
				/^(?:(?:if you (?:want|like),? )?I (?:can|could)(?: also| next)? |would you like me to |next(?: steps?)?[:：,] |(?:[-•]|\d+[.)]) )((?:add|build|test|implement|create|compare|write|show|explain|check|verify|review|generate|make|try|run|fix|update|export|convert|design|document|refactor|improve|outline)\b[^.!?]*)(?:[.!?]|$)/iu,
			)?.[1];
		if (action) {
			const item = action[0]?.toUpperCase() + action.slice(1).trimEnd();
			offer(item, "");
		}
		const cn = line
			.trim()
			.match(
				/^(?:(?:如果你愿意[，,])?我(?:还|也)?可以(?:继续|帮你)?|下一步[：，]|[-•] )((?:添加|支持|编写|实现|验证|测试|对比|整理|生成|制作|检查|优化|修复|设计|补充)[^。，！？]{2,26})[。！？]?$/u,
			)?.[1];
		if (cn) offer("", cn);
	}
	const gap = text
		.split(/[.!?。！？\n]/u)
		.find((line) =>
			/not (?:available|tested|verified)|couldn['’]t (?:test|verify|run)|unable to (?:test|verify|run)|untested|unverified|didn['’]t (?:run|test)|未测试|无法验证|未能验证|无法测试/iu.test(
				line,
			),
		);
	if (gap) {
		const browsers = [...new Set(gap.match(/\b(?:Safari|Firefox|Chrome|Edge|Chromium|WebKit)\b/gu))];
		if (browsers.length)
			offer(`Give me a test plan for ${browsers.join(" and ")}`, `列出在 ${browsers.join(" 和 ")} 上的测试步骤`);
		else offer("Show me how to verify the untested parts", "告诉我如何验证还没测试的部分");
	}
	const target = source.match(
		/(?:^|[\s`/])([\w-]{1,28}\.(?:html|tsx?|jsx?|py|rs|go|css|vue|sql|json|md|csv|pdf|xlsx|docx))\b/iu,
	)?.[1];
	if (/\b(?:drawing (?:app|tool|board)|whiteboard|paint app)\b|白板|绘图工具|画板/iu.test(text)) {
		if (!/import(?:ing)? (?:images?|photos?)|(?:image|photo) import|导入图片/iu.test(text))
			offer("Import images as a drawing background", "支持导入图片作为绘图背景");
		if (!/layers?|图层/iu.test(text)) offer("Add layers with visibility controls", "添加可以显示或隐藏的图层");
	}
	if (/\b(?:error|exception|failed|blocked|crashes|traceback|broken)\b|报错|错误|失败|崩溃/iu.test(text)) {
		offer("Show me the smallest way to reproduce it", "给我一个最小复现示例");
		offer("Walk me through the fix and how to test it", "分步说明修复和验证方法");
	}
	if (/\b(?:plugin|extension)s?\b|插件/iu.test(text)) {
		offer("Show me how to customize the plugin settings", "教我自定义插件设置");
		offer("Walk me through a quick plugin test", "带我快速测试一下插件");
	}
	if (/\b(?:fixed|resolved|patched|bug|regression)\b|修复|缺陷/iu.test(text)) {
		offer("Add a regression test for this fix", "为这个修复补一个回归测试");
		offer("Check for the same issue elsewhere", "检查其他地方是否也有类似问题");
	}
	if (
		/\b(?:webpage|interface|layout|UI|mobile|button|dashboard|website|html|component|editor|canvas)\b|界面|页面|布局|网页|组件/iu.test(
			text,
		)
	) {
		if (!/keyboard shortcuts|快捷键/iu.test(text))
			offer("Add keyboard shortcuts for common actions", "给常用操作加上快捷键");
		if (!/dark mode|深色模式/iu.test(text)) offer("Add a dark mode toggle", "添加深色模式切换");
		offer("Review the layout on small screens", "检查小屏幕上的布局");
	}
	if (
		/\b(?:versus|vs\.?|trade-offs?|options|alternatives|compared|pros and cons)\b|对比|优缺点|权衡|相比/iu.test(text)
	) {
		offer("Compare the trade-offs in a table", "用表格比较各方案的取舍");
		offer("Which would you pick for my use case?", "针对我的使用场景，你会选哪个？");
	}
	if (/\b(?:plan|roadmap|milestones|phases|proposal)\b|计划|规划|路线图/iu.test(text)) {
		offer("Break this into tasks with time estimates", "拆分任务并估算所需时间");
		offer("Show me the first step in detail", "详细说明第一步怎么做");
	}
	if (/\b(?:article|report|draft|document|essay|email|paper|chapter)\b|文章|报告|草稿|文档|论文/iu.test(text)) {
		offer("Make a one-paragraph executive summary", "用一段话总结核心内容");
		offer("Flag claims that need stronger evidence", "标出需要补充证据的论点");
	}
	if (target) offer(`Walk me through ${target}`, `带我读懂 ${target}`);
	if (
		/```|\b(?:code|function|implemented|api|script|tests?|build|installed|repository|commit|database)\b|代码|函数|实现|接口|脚本|测试|安装/iu.test(
			answer,
		)
	) {
		offer("Show me a minimal working example", "给我一个最小可运行示例");
		offer("Check for edge cases we missed", "检查是否遗漏了边界情况");
	}
	const topic = source.match(/\*\*([\p{L}][\p{L}\d '-]{1,26})\*\*/u)?.[1];
	if (topic) offer(`Give me an example of ${topic}`, `举例说明${topic}`);
	offer("Show me a concrete example", "用一个具体例子说明");
	offer("What are the main limitations?", "主要有哪些局限性？");
	return options.slice(0, 2);
}
