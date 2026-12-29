// Uses real Pi sessions, subagents, transcripts and composers in Chromium; only the Project marker and model are fixtures.
// roam-test: plugins ../.test-fixtures/projects node_modules/@earendil-works/pi-roam/src/api/v1/testing/faux-model-provider
import assert from "node:assert/strict";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as ctx,
	type KindName,
	type SessionId,
	until,
	uuidv7,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { AgentConversation, AgentKind, ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { SessionComposer, Transcript, TranscriptDock } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { Insights, SavedHighlights } from "peakyet-next-prompts/contract";
import nextPromptsWeb from "../../peakyet-next-prompts/web.tsx";

const main = "Fixed the export dialog.";
const thread = "Fixed the rendering bug.";
const detail = " The toolbar is available above the canvas and can be navigated with keyboard shortcuts.";
const draft = "Add a regression test for this fix";
const projectKind = "benv.projects.project" as KindName;
const highlights = "peakyet-reading-lens";

function model(provider: ProviderId) {
	return { provider, model: ids.model("faux-1"), thinking: "off" } as const;
}

async function provider(page: ComponentPage, script: string[]): Promise<ProviderId> {
	return (await page.things.make({
		kind: "pi.test-model-provider.faux" as KindName,
		workspace: page.team,
		name: "Scripted model",
		input: { script },
		by: { kind: "person", person: page.person },
	})) as ProviderId;
}

async function setup(page: ComponentPage, mainProvider: ProviderId, name: string) {
	const session = (await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: page.team,
		name,
		input: { model: model(mainProvider), shared: true },
		by: { kind: "person", person: page.person },
	})) as SessionId;
	const feed = await page.host.get(AgentConversation, { session, conversation: ROOT_MAIN }, ctx);
	const own = (await page.things.placesIn(session)).find((row) => row.kind === AgentKind.name);
	assert.ok(own, "the new session owns an agent thing");
	const agent = await page.host.get(AgentKind.contract, { workspace: session, thing: ids.thing(own.thing) }, ctx);
	try {
		await withTicks(feed, "send")!.submit(
			{ parts: ["Start a subagent"], whenBusy: "steer", requestId: uuidv7() },
			ctx,
		);
		const { rows } = await until(
			agent.subagents,
			({ rows }) => rows.length > 0,
			withAbortSignal(AbortSignal.timeout(10000), ctx),
		);
		return { session, conversation: rows[0]!.conversation };
	} finally {
		feed.release();
		agent.release();
	}
}

function View({ session, conversation }: { session: SessionId; conversation: ConversationKey }) {
	return (
		<div data-coding-session={session}>
			<Transcript session={session} conversation={conversation} />
			<TranscriptDock>
				<SessionComposer session={session} conversation={conversation} />
			</TranscriptDock>
		</div>
	);
}

function marked() {
	return Array.from(CSS.highlights.get(highlights) ?? [], (range) => {
		const selection = new Range();
		selection.setStart(range.startContainer, range.startOffset);
		selection.setEnd(range.endContainer, range.endOffset);
		return selection.toString();
	});
}

it("keeps helpers off in project threads and restores them in main chat and ordinary subagents", async () => {
	const page = await componentPage({ as: "owner", facets: [{ name: "peakyet.next-prompts", facet: nextPromptsWeb }] });
	const child = await provider(page, [thread + detail]);
	// The faux provider uses this prefix to return a scripted tool call rather than text.
	const orchestration = `\u0001call codemode ${JSON.stringify({
		code: `return await tools.pi__subagents__tools__spawn({ name: "Work", task: "Fix the bug", model: ${JSON.stringify(model(child))}, wait: true });`,
	})}`;
	const parent = await provider(page, [orchestration, main + detail]);
	const project = await setup(page, parent, "Project session");
	const ordinary = await setup(page, parent, "Ordinary session");
	const makeProject = (workspace: SessionId | typeof page.team) =>
		page.things.make({
			kind: projectKind,
			workspace,
			name: "Project",
			input: {},
			by: { kind: "person", person: page.person },
		});
	await makeProject(project.session);
	// A Project thing inherited from above is not an ordinary session's own Project.
	await makeProject(page.team);

	const show = async (where: typeof project, answer: string) => {
		page.render(<View {...where} />);
		await waitFor(() => {
			const host = document.querySelector("[data-coding-session]");
			assert.equal(host?.getAttribute("data-coding-session"), where.session);
			const transcript = host?.querySelector("[data-transcript]");
			assert.equal(transcript?.getAttribute("data-transcript"), where.conversation);
			assert.equal(transcript?.querySelector("[data-transcript-markdown]")?.textContent?.trim(), answer + detail);
			assert.ok(transcript?.querySelector("[data-transcript-answer-foot]"));
		});
	};

	const showProjectThread = async () => {
		// Record attempts to hold helper data, as well as transient portals and paints while scope resolves.
		const registrations: string[] = [];
		const hold = page.host.hold.bind(page.host);
		page.host.hold = (...args) => {
			const [{ name }] = args;
			if (name === Insights.name || name === SavedHighlights.name) registrations.push(name);
			return hold(...args);
		};
		const set = CSS.highlights.set;
		CSS.highlights.set = (name, group) => {
			registrations.push(name);
			return set.call(CSS.highlights, name, group);
		};
		const portals = new MutationObserver((records) => {
			for (const { addedNodes } of records)
				for (const node of addedNodes)
					if (node instanceof HTMLElement && node.matches("[data-next-prompts]")) registrations.push("chips");
		});
		portals.observe(document.body, { childList: true, subtree: true });
		try {
			await show(project, thread);
			await page.loaded();
			assert.deepEqual(registrations, []);
			assert.deepEqual(marked(), []);
			assert.equal(document.querySelector("[data-next-prompts]"), null);
		} finally {
			portals.disconnect();
			CSS.highlights.set = set;
			page.host.hold = hold;
		}
	};

	await showProjectThread();
	await show({ session: project.session, conversation: ROOT_MAIN }, main);
	await page.screen.findByRole("button", { name: draft });
	await waitFor(() => assert.deepEqual(marked(), [main]));

	// Returning to the child removes the previous main chat's highlights and draft portal.
	await showProjectThread();
	await show(ordinary, thread);
	await page.screen.findByRole("button", { name: draft });
	await waitFor(() => assert.deepEqual(marked(), [thread]));
});
