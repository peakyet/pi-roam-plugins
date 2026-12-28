// The plugin's page facet: a "Live page" viewer for HTML files of the project (scripts and sibling files run in an
// isolated sandboxed frame), and the wiring that sends a question from that frame to the session's agent.

import type { Context, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { defineFacet, Translations, withAbortSignal } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import {
	type FileViewer,
	type FileViewerProps,
	fileViewer,
	type ViewedFile,
	type ViewerStatus,
} from "@earendil-works/pi-roam/v1/web/files";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { LivePage } from "./contract.ts";
import { messages } from "./messages.ts";
import { BRIDGE_SOURCE, inProject } from "./own.ts";
import { fitPane } from "./pane.ts";
import { livePagePlugin } from "./plugin.ts";
import { connectReader } from "./reader-store.ts";

/** The viewer's own name in the File pane's viewers menu. */
export const LIVE_VIEWER: FileViewer = {
	viewer: livePagePlugin.id("live"),
	title: messages.message("viewerTitle"),
	extensions: ["html", "htm"],
	holds: "text",
	component: LivePageView,
};

export default defineFacet((_host, self) => {
	fileViewer(self, LIVE_VIEWER);
	self.contribute(Translations, messages.translations);
});

/** Where the file shows: its workspace (the session) and machine, read from the page address Files signs. */
type Where = { readonly workspace: WorkspaceId; readonly machine: MachineId };

/** No state read from `LivePage`: its methods only. */
const NO_READ: readonly [] = [];

/** A question the bridge in the frame posts. */
type BridgeAsk = {
	readonly title: string;
	readonly askKind: "text" | "area";
	readonly question: string;
	readonly quote: string;
	readonly section: string;
	readonly snapshot: string;
};

/** What the notice above the page says while a question goes out or has gone. */
type Notice =
	| { readonly kind: "sending" }
	| { readonly kind: "sent" }
	| { readonly kind: "error"; readonly text: string };

/** HTML file `file`: its live preview in an isolated frame, or the refusal for a file outside the project. */
function LivePageView({ file, onStatus }: FileViewerProps) {
	const { t } = useMessages(messages);
	const allowed = inProject(file.path);
	const report = useEffectEvent((status: ViewerStatus) => onStatus(status));
	useEffect(() => {
		if (!allowed) report({ kind: "failed", text: t("restricted") });
	}, [allowed, t]);
	if (!allowed) return null;
	return <LiveFrame key={file.path} file={file} onStatus={onStatus} />;
}

/** The live frame of HTML file `file` and the question flow around it. */
function LiveFrame({ file, onStatus }: FileViewerProps) {
	const { t } = useMessages(messages);
	const report = useEffectEvent((status: ViewerStatus) => onStatus(status));
	const reportNoAddress = useEffectEvent(() => report({ kind: "failed", text: t("noPageAddress") }));

	// 1. The page address Files signs carries the workspace (session) and machine this file shows at.
	const pageAction = useAction();
	const askPage = useEffectEvent(pageAction.overlap);
	const [page, setPage] = useState<{ readonly file: ViewedFile; readonly where: Where }>();
	useEffect(() => {
		const abort = new AbortController();
		let live = true;
		void askPage(async (ctx) => parseWhere(await file.page(withAbortSignal(abort.signal, ctx)))).then((result) => {
			if (!live) return;
			if (result.kind === "failed") {
				report({ kind: "failed", text: result.error });
				return;
			}
			const where = result.value;
			if (where === undefined) {
				reportNoAddress();
				return;
			}
			setPage({ file, where });
		});
		return () => {
			live = false;
			abort.abort();
		};
	}, [file]);
	const where = page?.file === file ? page.where : undefined;

	// 2. Hold LivePage for that workspace and machine, and sign the live route's address for this file.
	const hold = useHeld(LivePage, where, NO_READ);
	const plain = hold.kind === "ready" ? hold.held.plain : undefined;
	const liveAction = useAction(plain);
	const signUrl = useEffectEvent(liveAction.overlap);
	const [liveUrl, setLiveUrl] = useState<string>();
	useEffect(() => {
		if (plain === undefined) return;
		let live = true;
		void signUrl(async (ctx: Context) => (await plain.url({ path: file.path }, ctx)).url).then((result) => {
			if (!live) return;
			if (result.kind === "failed") {
				report({ kind: "failed", text: result.error });
				return;
			}
			setLiveUrl(result.value);
		});
		return () => {
			live = false;
		};
	}, [plain, file.path]);

	// 3. Questions the bridge in the frame posts: send each to the session's agent.
	const frame = useRef<HTMLIFrameElement | null>(null);
	const [notice, setNotice] = useState<Notice>();
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const sendQuestion = useEffectEvent((ask: BridgeAsk) => {
		if (plain === undefined) return;
		setNotice({ kind: "sending" });
		void liveAction
			.overlap((ctx) => plain.ask({ ...ask, path: file.path }, ctx))
			.then((result) => {
				clearTimeout(timer.current);
				if (result.kind === "done") {
					setNotice({ kind: "sent" });
					timer.current = setTimeout(() => setNotice(undefined), 3500);
				} else {
					setNotice({ kind: "error", text: result.error });
					timer.current = setTimeout(() => setNotice(undefined), 9000);
				}
			});
	});
	useEffect(() => {
		let disconnect: (() => void) | undefined;
		const onMessage = (event: MessageEvent) => {
			const win = frame.current?.contentWindow;
			if (win === null || win === undefined || event.source !== win) return;
			if (where?.machine && event.data?.source === BRIDGE_SOURCE && event.data.kind === "reader" && event.ports[0]) {
				disconnect?.();
				disconnect = connectReader(event.ports[0], where.machine, event.data.path);
				return;
			}
			const ask = parseBridgeAsk(event.data);
			if (ask !== undefined) sendQuestion(ask);
		};
		window.addEventListener("message", onMessage);
		return () => {
			disconnect?.();
			window.removeEventListener("message", onMessage);
		};
	}, [where?.machine]);
	useEffect(() => () => clearTimeout(timer.current), []);

	if (liveUrl === undefined) return null;
	return (
		<div ref={fitPane} data-live-page="" style={{ position: "relative", width: "100%", height: "70vh" }}>
			<iframe
				data-live-page-frame=""
				onLoad={() => onStatus({ kind: "shown" })}
				ref={frame}
				sandbox="allow-scripts"
				src={liveUrl}
				style={{
					position: "absolute",
					inset: 0,
					width: "100%",
					height: "100%",
					border: "none",
					background: "#fff",
				}}
				title={file.name}
			/>
			{notice === undefined ? null : (
				<output
					data-live-page-notice={notice.kind}
					style={{
						position: "absolute",
						right: 14,
						bottom: 56,
						maxWidth: "min(360px, calc(100% - 28px))",
						padding: "8px 12px",
						borderRadius: 999,
						font: "600 12px/1.3 system-ui, sans-serif",
						color: "#fff",
						background: notice.kind === "error" ? "#b91c1c" : "#065f46",
						boxShadow: "0 4px 14px rgba(15, 23, 42, 0.3)",
					}}
				>
					{notice.kind === "sending"
						? "Sending to the agent…"
						: notice.kind === "sent"
							? "Sent to the agent"
							: `Could not send: ${notice.text}`}
				</output>
			)}
		</div>
	);
}

/** Workspace and machine from a Files page address: `/x/pi.files/page/<workspace>/<machine>/…`. */
function parseWhere(url: string): Where | undefined {
	let pathname: string;
	try {
		pathname = new URL(url, window.location.origin).pathname;
	} catch {
		return undefined;
	}
	const prefix = "/x/pi.files/page/";
	if (!pathname.startsWith(prefix)) return undefined;
	const [workspace, machine] = pathname.slice(prefix.length).split("/");
	if (workspace === undefined || machine === undefined || workspace === "" || machine === "") return undefined;
	return {
		workspace: decodeURIComponent(workspace) as WorkspaceId,
		machine: decodeURIComponent(machine) as MachineId,
	};
}

/** A question the frame's bridge posted, checked and bounded; `undefined` for anything else. */
function parseBridgeAsk(data: unknown): BridgeAsk | undefined {
	if (typeof data !== "object" || data === null) return undefined;
	const message = data as { readonly source?: unknown; readonly kind?: unknown; readonly ask?: unknown };
	if (message.source !== BRIDGE_SOURCE || message.kind !== "ask") return undefined;
	if (typeof message.ask !== "object" || message.ask === null) return undefined;
	const ask = message.ask as Record<string, unknown>;
	const askKind = ask.askKind === "area" ? "area" : ask.askKind === "text" ? "text" : undefined;
	const question = typeof ask.question === "string" ? ask.question.trim().slice(0, 4000) : "";
	if (askKind === undefined || question === "") return undefined;
	return {
		title: typeof ask.title === "string" ? ask.title.slice(0, 300) : "",
		askKind,
		question,
		quote: typeof ask.quote === "string" ? ask.quote.slice(0, 8000) : "",
		section: typeof ask.section === "string" ? ask.section.slice(0, 400) : "",
		snapshot: typeof ask.snapshot === "string" ? ask.snapshot.slice(0, 16000) : "",
	};
}
