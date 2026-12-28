// The plugin's server facet: the signed live route that serves a project HTML file with its scripts and the files
// beside it, and the `LivePage` object whose `ask` sends a question from that page to the session's agent.

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import {
	type Admit,
	allow,
	BACKGROUND_CONTEXT,
	type Ctx,
	checkValue,
	constant,
	contribute,
	defineFacet,
	deny,
	type FacetHost,
	forbidden,
	type PiRoamPrincipal,
	type Reference,
	segmentsPath,
	sessionOf,
	uuidv7,
	WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { Http, type HttpRequest, type HttpResponse, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, type MachineKeep, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { AgentConversation, ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import { bundleAssets } from "./assets.ts";
import { BRIDGE_SCRIPT } from "./bridge.ts";
import { type AskInput, LivePage } from "./contract.ts";
import { messages } from "./messages.ts";
import { inProject, LIVE_PATH, PROJECT_ROOT } from "./own.ts";
import { livePagePlugin } from "./plugin.ts";

/** The key the live route's capability tokens are signed with: one per run of the server. */
const SECRET = randomBytes(32);

/** How long an address the live route handed out keeps working: six hours. */
const TOKEN_LIFE_MS = 6 * 60 * 60 * 1000;

/** The largest file the live route serves: 16 MiB. */
const MAX_FILE = 16 * 1024 * 1024;

/** Content types of the files a lesson is made of, by the file's extension (lower case). */
const MIME: Readonly<Record<string, string>> = {
	html: "text/html; charset=utf-8",
	htm: "text/html; charset=utf-8",
	css: "text/css; charset=utf-8",
	js: "text/javascript; charset=utf-8",
	mjs: "text/javascript; charset=utf-8",
	json: "application/json; charset=utf-8",
	svg: "image/svg+xml",
	png: "image/png",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	gif: "image/gif",
	webp: "image/webp",
	avif: "image/avif",
	ico: "image/x-icon",
	woff2: "font/woff2",
	woff: "font/woff",
	ttf: "font/ttf",
	otf: "font/otf",
	txt: "text/plain; charset=utf-8",
	md: "text/plain; charset=utf-8",
	wasm: "application/wasm",
};

/** Serves the plugin's object and its live route on `host`. */
export default defineFacet((host: FacetHost<PiRoamPrincipal>) => {
	serveLivePage(host);
	serveRoute(host);
});

/** `LivePage`'s admission: any person; the methods check what they do. */
const admitPerson: Admit<typeof LivePage, PiRoamPrincipal> = (_params, principal) =>
	principal.kind === "person" ? constant(allow({})) : constant(deny("live-page: only a person previews a page"));

/** Serves the `LivePage` object on `host`. */
function serveLivePage(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		LivePage,
		({ workspace, machine }, principal, _admitted, _self) => ({
			url: async ({ path }) => {
				needPerson(principal);
				needProject(path);
				return { url: liveUrl(workspace, machine, path) };
			},
			ask: async (input, ctx) => {
				needPerson(principal);
				needProject(input.path);
				await sendQuestion(workspace, input, ctx);
				return { sent: true as const };
			},
		}),
		{ admit: admitPerson },
	);
}

/** The live route and what Pi's page's CSP needs to frame it. */
function serveRoute(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, livePagePlugin.id("live-route"), (self) => {
		const things = self.get(Things, {});
		const keep = self.registry(MachineConnections);
		self.contribute(Http, {
			csp: { "frame-src": ["'self'"] },
			routes: {
				[`GET ${LIVE_PATH}/:token/:workspace/:machine/*`]: {
					handler: (request, ctx) => live(request, ctx, things, keep.value),
					// No Pi principal: the address carries the plugin's own capability token (sibling files load without one).
					public: true,
				},
			},
		});
	});
}

/** A person's request: refused for anyone else (an agent, the server). */
function needPerson(principal: PiRoamPrincipal | undefined): void {
	if (principal?.kind !== "person") {
		throw forbidden("live-page: live preview needs a person's sign-in", { message: messages.message("noSignIn") });
	}
}

/** Refuses `path` outside the project. */
function needProject(path: string): void {
	if (!inProject(path)) {
		throw forbidden(`live-page: ${path} is outside the project`, { message: messages.message("restricted") });
	}
}

/** A capability token for the live route at `workspace` and `machine`: its expiry and a signature over the project. */
function liveToken(workspace: string, machine: string): string {
	const exp = Math.floor((Date.now() + TOKEN_LIFE_MS) / 1000);
	const mac = createHmac("sha256", SECRET)
		.update(`${exp}\\0${workspace}\\0${machine}\\0${PROJECT_ROOT}`)
		.digest("base64url");
	return `${exp}.${mac}`;
}

/** Whether `token` is one this run of the server signed for `workspace` and `machine` and it has not expired. */
function tokenOk(token: string, workspace: string, machine: string): boolean {
	const dot = token.indexOf(".");
	if (dot <= 0) return false;
	const exp = Number(token.slice(0, dot));
	if (!Number.isFinite(exp) || exp * 1000 < Date.now()) return false;
	const given = Buffer.from(token.slice(dot + 1), "base64url");
	const want = createHmac("sha256", SECRET).update(`${exp}\\0${workspace}\\0${machine}\\0${PROJECT_ROOT}`).digest();
	return given.length === want.length && timingSafeEqual(given, want);
}

/** The live route's address of file `path` on `machine` at `workspace`: relative paths in the page stay below it. */
function liveUrl(workspace: string, machine: string, path: string): string {
	const token = liveToken(workspace, machine);
	const segments = path
		.split("/")
		.filter((part) => part.length > 0)
		.map(encodeURIComponent);
	return [
		LIVE_PATH,
		encodeURIComponent(token),
		encodeURIComponent(workspace),
		encodeURIComponent(machine),
		...segments,
	].join("/");
}

/** Whether `value` is there and passes `schema`. */
function valid(schema: typeof WorkspaceId | typeof MachineId, value: string | undefined): boolean {
	return value !== undefined && checkValue(schema, value) === undefined;
}

/** File name `name`'s extension, lower case; `undefined` for a name without one. */
function extensionOf(name: string): string | undefined {
	const dot = name.lastIndexOf(".");
	return dot <= 0 ? undefined : name.slice(dot + 1).toLowerCase();
}

/**
 * The answer to the live route's request: the file's bytes (an HTML file with the question script injected), under a
 * CSP of its own; 403 without a valid token or outside the project.
 */
async function live(
	request: HttpRequest,
	ctx: Ctx,
	things: Reference<typeof Things>,
	keep: MachineKeep,
): Promise<HttpResponse> {
	const { token, workspace: askedWorkspace, machine: askedMachine, "*": rest } = request.params;
	const path = segmentsPath(rest === undefined || rest === "" ? [] : rest.split("/"));
	if (
		token === undefined ||
		path === undefined ||
		!valid(WorkspaceId, askedWorkspace) ||
		!valid(MachineId, askedMachine)
	) {
		return { kind: "error", status: 400 };
	}
	const workspace = askedWorkspace as WorkspaceId;
	const machine = askedMachine as MachineId;
	if (!tokenOk(token, workspace, machine)) return { kind: "error", status: 403 };
	if (!inProject(path)) return { kind: "error", status: 403 };
	let at: Awaited<ReturnType<typeof reachMachine>>;
	try {
		at = await reachMachine(things, keep, workspace, machine, ctx);
	} catch {
		return { kind: "error", status: 404 };
	}
	if (at === undefined) return { kind: "error", status: 404 };
	const env = at.env;
	async function readFile(
		path: string,
		limit: number,
	): Promise<{ status: 403 | 404 | 413 | 500 } | { name: string; body: Buffer }> {
		const canon = await env.canonicalPath(path, ctx);
		if (!canon.ok) return { status: 404 };
		if (!inProject(canon.value)) return { status: 403 };
		const opened = await env.openBinaryReader(canon.value, { noFollow: true }, ctx);
		if (!opened.ok) return { status: 404 };
		const reader = opened.value;
		try {
			const info = await reader.info(ctx);
			if (!info.ok) return { status: 404 };
			const { name, size } = info.value;
			if (size > limit) return { status: 413 };
			const chunks: Buffer[] = [];
			let offset = 0;
			while (offset < size) {
				const part = await reader.read(offset, Math.min(1 << 20, size - offset), ctx);
				if (!part.ok) return { status: 500 };
				if (part.value.length === 0) return { status: 500 };
				chunks.push(Buffer.from(part.value));
				offset += part.value.length;
			}
			return { name, body: Buffer.concat(chunks) };
		} finally {
			await reader.close(BACKGROUND_CONTEXT);
		}
	}

	const file = await readFile(path, MAX_FILE);
	if ("status" in file) return { kind: "error", status: file.status };
	const { name, body } = file;
	const ext = extensionOf(name);
	const isHtml = ext === "html" || ext === "htm";
	if (isHtml) {
		const html = await bundleAssets(body.toString("utf8"), path, async (asset, limit) => {
			const result = await readFile(asset, limit);
			return "body" in result ? result.body : undefined;
		});
		return { kind: "html", body: withBridge(html), headers: liveHeaders(request, true) };
	}
	const mime = (ext === undefined ? undefined : MIME[ext]) ?? "application/octet-stream";
	return {
		kind: "bytes",
		mime,
		size: body.length,
		inline: true,
		read: async (from: number, length: number) => body.subarray(from, Math.min(body.length, from + length)),
		headers: liveHeaders(request, isHtml),
	};
}

/** The headers of the live route's answer: a CSP of its own for an HTML page (scripts and sibling files under the project's origin, nothing else from Pi), none but the type guards for an asset. */
function liveHeaders(request: HttpRequest, isHtml: boolean): Readonly<Record<string, string>> {
	const base: Record<string, string> = {
		"X-Content-Type-Options": "nosniff",
		"Cache-Control": "no-store",
	};
	if (!isHtml) return base;
	const own = request.origin;
	const ancestors = request.framer === undefined ? "'self'" : `'self' ${request.framer}`;
	const csp = [
		"default-src 'none'",
		`script-src 'unsafe-inline' 'unsafe-eval' data: ${own} https:`,
		`style-src 'unsafe-inline' data: ${own} https:`,
		`img-src data: blob: ${own} https:`,
		`font-src data: ${own} https:`,
		`media-src data: blob: ${own} https:`,
		"connect-src https:",
		"worker-src blob:",
		"frame-src 'none'",
		"base-uri 'none'",
		"form-action 'none'",
		"sandbox allow-scripts allow-modals",
		`frame-ancestors ${ancestors}`,
	].join("; ");
	return { ...base, "Content-Security-Policy": csp };
}

/** `html` with the question script inserted after its doctype (before it would put the page in quirks mode). */
function withBridge(html: string): string {
	const script = `<script>${BRIDGE_SCRIPT}</script>`;
	const doctype = /^(?:\s|<!--[\s\S]*?-->)*<!doctype\s+html\b[^>]*>/i.exec(html);
	if (doctype === null) return `${script}${html}`;
	const at = doctype[0].length;
	return `${html.slice(0, at)}${script}${html.slice(at)}`;
}

/** Sends `input`'s question to the agent of session `workspace`'s main conversation, as the calling person. */
async function sendQuestion(workspace: WorkspaceId, input: AskInput, ctx: Ctx): Promise<void> {
	const feed = await ctx.get(AgentConversation, { session: sessionOf(workspace), conversation: ROOT_MAIN });
	const send = withTicks(feed, "send");
	if (send === undefined) {
		throw forbidden("live-page: you may not send messages in this session", { message: messages.message("noSend") });
	}
	await send.submit({ parts: [questionText(input)], whenBusy: "followUp", requestId: uuidv7() }, ctx);
}

/** The words the agent reads for question `input`: the file, the selection or area, the question and the page snapshot. */
function questionText(input: AskInput): string {
	const lines: string[] = [];
	lines.push("[Question about a page in the live preview]");
	const title = input.title.trim();
	lines.push(`File: \`${input.path}\`${title === "" ? "" : ` — ${title}`}`);
	const section = input.section.trim();
	if (section !== "") lines.push(`Section: ${section}`);
	lines.push(input.askKind === "area" ? "Selected area:" : "Selected text:");
	const quote = input.quote.trim();
	lines.push(
		quote === ""
			? "> (nothing selected)"
			: quote
					.split("\n")
					.map((line) => `> ${line}`)
					.join("\n"),
	);
	lines.push("");
	lines.push(`Question: ${input.question.trim()}`);
	const snapshot = input.snapshot.trim();
	if (snapshot !== "") {
		lines.push("");
		lines.push("Rendered text of the section when the question was asked (the visible text, lab readouts included):");
		lines.push(snapshot);
	}
	return lines.join("\n");
}
