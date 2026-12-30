// roam-test: plugins coordinator peakyet-archive-cleaner peakyet-live-page peakyet-next-prompts peakyet-reading-lens peakyet-schedule node_modules/@earendil-works/pi-roam/src/api/v1/testing/faux-model-provider
import assert from "node:assert/strict";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as ctx,
	type KindName,
	type SessionId,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import {
	AgentConversation,
	AgentKind,
	ROOT_MAIN,
	SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type ComponentPage,
	componentPage,
} from "@earendil-works/pi-roam/v1/testing/component";
import { navigate, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor, within } from "@testing-library/dom";
import facet0 from "./coordinator/web.tsx";
import facet1 from "./peakyet-archive-cleaner/web.tsx";
import facet2 from "./peakyet-live-page/web.tsx";
import facet3 from "./peakyet-next-prompts/web.tsx";
import facet4 from "./peakyet-reading-lens/web.tsx";
import facet5 from "./peakyet-schedule/web.tsx";

const facets = [
	{ name: "test.0", facet: facet0 },
	{ name: "test.1", facet: facet1 },
	{ name: "test.2", facet: facet2 },
	{ name: "test.3", facet: facet3 },
	{ name: "test.4", facet: facet4 },
	{ name: "test.5", facet: facet5 },
];

import { Schedule } from "./peakyet-schedule/own.ts";

const WORKSPACE = "badlogic.coordinator.workspace" as KindName;
const ANSWER =
	"Fixed the rendering bug. The toolbar can now be navigated with keyboard shortcuts.";
const DRAFT = "Add a regression test for this fix";
function NativePage() {
	const Frame = useRegistry(PageRoot);
	return Frame ? <Frame /> : null;
}
function uri(pi: WorkspaceId, base: WorkspaceId, session?: WorkspaceId) {
	return `/w/${pi}/${base}${session ? `/${session}` : ""}?app=badlogic.coordinator.app`;
}
async function personSays(
	page: ComponentPage,
	session: SessionId,
	text: string,
) {
	const feed = await page.host.get(
		AgentConversation,
		{ session, conversation: ROOT_MAIN },
		ctx,
	);
	try {
		const send = withTicks(feed, "send");
		assert.ok(send);
		await send.submit(
			{ parts: [text], whenBusy: "followUp", requestId: uuidv7() },
			ctx,
		);
	} finally {
		feed.release();
	}
}
async function setup() {
	let base!: WorkspaceId;
	const page = await componentPage({
		as: "owner",
		facets,
		address: async ({ pi, person }, things) => {
			base = await things.makeWorkspace({
				kind: WORKSPACE,
				workspace: pi,
				name: "Test Coordinator",
				input: {},
				by: { kind: "person", person },
			});
			return uri(pi, base);
		},
	});
	const by = { kind: "person", person: page.person } as const;
	const provider = (await page.things.make({
		kind: "pi.test-model-provider.faux" as KindName,
		workspace: page.pi,
		name: "Faux",
		input: { script: [ANSWER] },
		by,
	})) as ProviderId;
	const model = {
		provider,
		model: ids.model("faux-1"),
		thinking: "off",
	} as const;
	const makeThread = async (name: string, workspace = base) =>
		(await page.things.makeWorkspace({
			kind: SessionWorkspace.name,
			workspace,
			name,
			input: { model, shared: true },
			by,
		})) as SessionId;
	let chat!: SessionId;
	await waitFor(async () => {
		const row = (await page.things.children(base)).find(
			(x) => x.name === "Coordinator",
		);
		assert.ok(row);
		chat = row.workspace as SessionId;
	});
	const own = (await page.things.placesIn(chat)).find(
		(x) => x.kind === AgentKind.name,
	);
	assert.ok(own);
	const actor = await page.host.get(
		AgentKind.contract,
		{ workspace: chat, thing: ids.thing(own.thing) },
		ctx,
	);
	try {
		const configure = withTicks(actor, "configure");
		assert.ok(configure);
		await configure.setModel({ model }, ctx);
	} finally {
		actor.release();
	}
	page.render(<NativePage />);
	await waitFor(() =>
		assert.ok(document.querySelector(`[data-coordinator-screen="${base}"]`)),
	);
	return { page, base, chat, makeThread };
}
const sessionHost = (session: SessionId) => {
	const host = document.querySelector<HTMLElement>(
		`[data-transcript-session="${session}"], [data-coding-session="${session}"]`,
	);
	assert.ok(host, `session rendered: ${session}`);
	return host;
};
const scope = (session: SessionId) => within(sessionHost(session));
it("runs both reply helpers and targets the right composer in Coordinator chat and a delegated thread", async () => {
	const { page, base, chat, makeThread } = await setup();
	const thread = await makeThread("Thread for follow-ups");
	const chip = (session: SessionId) =>
		waitFor(() => scope(session).getByRole("button", { name: DRAFT }));
	const sent = (session: SessionId) =>
		scope(session).queryAllByText(DRAFT, {
			selector: "[data-transcript-user=own] *",
		});
	const answers = (session: SessionId) =>
		Array.from(sessionHost(session).querySelectorAll("[data-transcript-answer=final]"))
			.filter((answer) => answer.textContent?.includes(ANSWER));
	await personSays(page, chat, "Fix the rendering bug");
	await chip(chat);
	navigate(uri(page.pi, base, thread));
	await personSays(page, thread, "Fix the rendering bug");
	const threadChip = await chip(thread);
	await waitFor(() =>
		assert.equal(CSS.highlights.get("peakyet-reading-lens")?.size, 2),
	);
	await page.user.click(threadChip);
	await waitFor(() => {
		assert.equal(sent(thread).length, 1);
		assert.equal(answers(thread).length, 2); // It reached the agent, not people-only chat.
	});
	navigate(uri(page.pi, base));
	const chatChip = await chip(chat);
	const editor = chatChip
		.closest("[data-next-prompts]")
		?.nextElementSibling?.querySelector("[contenteditable=true]");
	assert.ok(editor);
	await page.user.click(chatChip, "right");
	await waitFor(() => assert.equal(editor.textContent?.trim(), DRAFT));
	assert.equal(document.activeElement, editor);
	assert.equal(sent(chat).length, 0);
	await page.user.keyboard("{Control>}a{/Control}{Backspace}");
	await page.user.click(await chip(chat));
	await waitFor(() => {
		assert.equal(sent(chat).length, 1);
		assert.equal(answers(chat).length, 2);
	});
});

const byRole = (page: ComponentPage, name: string) =>
	page.screen.findByRole("button", { name });
async function click(page: ComponentPage, name: string) {
	await page.user.click(await byRole(page, name));
}
it("cleans only local archived threads and protects the coordinator chat from global cleanup", async () => {
	const { page, base, chat, makeThread } = await setup();
	const archived = await makeThread("Archived local thread");
	const ordinary = await makeThread("Ordinary archived session", page.pi);
	await page.things.setArchived({
		parent: base,
		workspace: archived,
		archived: true,
	});
	await page.things.setArchived({
		parent: page.pi,
		workspace: ordinary,
		archived: true,
	});
	await click(page, "Delete archived Coordinator threads");
	await page.screen.findByText("Delete 1 archived session?");
	await click(page, "Delete all");
	await waitFor(async () =>
		assert.equal(await page.things.workspace(archived), undefined),
	);
	assert.ok(await page.things.workspace(ordinary));
	assert.ok(await page.things.workspace(chat));
	await page.things.setArchived({
		parent: base,
		workspace: chat,
		archived: true,
	});
	navigate(`/w/${page.pi}?app=pi.coding.app`);
	const bulk = await byRole(page, "Delete all archived sessions");
	const fold = bulk.closest("[data-coding-archive-fold]");
	assert.ok(fold);
	await page.user.hover(fold);
	await page.user.click(bulk);
	await page.screen.findByText("Delete 1 archived session?");
	await click(page, "Delete all");
	await waitFor(async () =>
		assert.equal(await page.things.workspace(ordinary), undefined),
	);
	assert.ok(
		await page.things.workspace(chat),
		"the archived chat is protected",
	);
});

it("schedules for the exact Coordinator chat and thread, and returns from the manager to Coordinator", async () => {
	const { page, base, chat, makeThread } = await setup();
	const thread = await makeThread("Schedule thread");
	const draft = async (session: SessionId, prompt: string) => {
		const clock = await waitFor(() =>
			scope(session).getByRole("button", { name: "Schedule tasks" }),
		);
		await page.user.click(clock);
		await page.loaded();
		(await byRole(page, "New task")).focus();
		await page.user.keyboard("{Enter}");
		await page.user.type(
			await page.screen.findByRole("textbox", { name: "Prompt" }),
			prompt,
		);
		await click(page, "Schedule prompt");
		await page.screen.findByText(prompt);
		await page.loaded();
		const cfg = await page.host.get(Schedule, { session }, ctx);
		try {
			assert.deepEqual(
				(await cfg.list({}, ctx)).map((x) => x.prompt),
				[prompt],
			);
		} finally {
			cfg.release();
		}
	};
	await draft(chat, "Schedule in coordinator chat");
	await click(page, "Back to Chat");
	await waitFor(() =>
		assert.ok(document.querySelector(`[data-coordinator-screen="${base}"]`)),
	);
	navigate(uri(page.pi, base, thread));
	await draft(thread, "Schedule in delegated thread");
});

it("previews and sends Live Page questions only to the originating Coordinator session", async () => {
	const { page, base, chat, makeThread } = await setup();
	const thread = await makeThread("Preview thread");
	async function openPreview(session: SessionId) {
		await page.user.click(
			await waitFor(() =>
				scope(session).getByRole("button", { name: "Live page" }),
			),
		);
		const ready = new Promise<MessageEvent>((resolve) => {
			function onMessage(e: MessageEvent) {
				if (e.data !== "peakyet-fixture-ready") return;
				window.removeEventListener("message", onMessage);
				resolve(e);
			}
			window.addEventListener("message", onMessage);
		});
		await click(page, "preview.html");
		const event = await ready;
		const frame = document.querySelector<HTMLIFrameElement>(
			"[data-live-page-frame]",
		);
		assert.ok(frame?.contentWindow);
		assert.equal(frame.contentWindow, event.source);
		assert.equal(frame.sandbox.value, "allow-scripts");
		frame.contentWindow.postMessage("test-live-question", "*");
		await page.screen.findByText("Sent to the agent");
		await page.user.keyboard("{Escape}");
		await waitFor(() =>
			assert.ok(scope(session).getByText(/Question: Explain this fixture/u)),
		);
	}
	await openPreview(chat);
	navigate(uri(page.pi, base, thread));
	await waitFor(() =>
		assert.equal(
			scope(thread).queryByText(/Question: Explain this fixture/u),
			null,
		),
	);
	await openPreview(thread);
});
