// The archive cleaner's page facet: a trash button on the coding rail's Archive fold line that deletes every archived
// session at once, and an eraser beside it that deletes the leftovers of deleted sessions.
//
// The coding plugin draws the Archive fold (`pi.coding.archive-section`) and gives no slot on its line, so the buttons
// are put beside the fold's chevron through a portal into the fold line's end (`[data-coding-archive-fold]`'s last
// child).
// Pressed, the trash button loads every page of the archive list (`useArchived`), waits for each live parent's hold to
// say whether the reader has Move there, then asks once in a `ConfirmSheet`; the sheet's own call removes each archived
// session through its parent's `removeWorkspace` and shows any refusal itself. Only sessions are removed here (never
// archived projects or other places); a session whose parent gives no Move is left archived and said so in the confirm.
//
// The eraser holds `Leftovers` (This device's uploads and scratch folders no workspace has now: the Pi's owners only)
// and scans it once; while any is found it shows beside the trash, and its confirm removes them all through the same
// object, then scans again (a folder the machine refused stays, and a note says how many).

import { IconButton, Text } from "@earendil-works/elanor-react";
import {
	type Context,
	defineFacet,
	formatBytes,
	Translations,
	type ViewId,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ConfirmSheet,
	DeleteIcon,
	ErrorLine,
	InkEraserIcon,
	useAction,
	useArchived,
	useHeld,
	useHeldEach,
	useMessages,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { useDrawingApp } from "@earendil-works/pi-roam/v1/web/kit";
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./button.module.css";
import { messages } from "./messages.ts";
import { type LeftoverScan, Leftovers } from "./own.ts";
import { archiveCleanerPlugin } from "./plugin.ts";

/** The archive list's screen: one of the page's own, so its hold serves every visit and the rail's Archive fold is apart. */
const COORDINATOR_APP = "badlogic.coordinator.app" as ViewId;
const COORDINATOR_KIND = "badlogic.coordinator.workspace";
const INFO = ["info"] as const;
const ACTIVITY = ["activity"] as const;
const SCREEN = { screen: archiveCleanerPlugin.id("archived") } as const;

/** The Archive fold line's dom attribute, from the coding plugin's `FoldLine` (`data-coding-archive-fold`). */
const FOLD = "[data-coding-archive-fold]";

export default defineFacet((_host, self) => {
	self.contribute(CodingRailSections, [
		{ slot: "body", part: archiveCleanerPlugin.id("section"), order: 91, component: ArchiveCleanerButton },
	]);
	self.contribute(Translations, messages.translations);
	composerPart(self, {
		slot: "controls",
		part: archiveCleanerPlugin.id("thread-cleaner"),
		component: CoordinatorCleaner,
	});
});

/** Where the button's sweep stands: idle, loading the rest of the archive list, or asking to delete. */
type Phase = "idle" | "loading" | "asking";

/**
 * The box the button portals into: the fold line's end (its chevron's span), or `null` until the rail draws the fold.
 * Watches the document while mounted, as the rail may redraw the fold line under it.
 */
function useFoldEnd(): HTMLElement | null {
	const [end, setEnd] = useState<HTMLElement | null>(null);
	useEffect(() => {
		const find = () => {
			const fold = document.querySelector(FOLD);
			const last = fold?.lastElementChild;
			const next = last instanceof HTMLElement ? last : null;
			setEnd((before) => (before?.isConnected && before === next ? before : next));
		};
		find();
		const observer = new MutationObserver(find);
		observer.observe(document.body, { childList: true, subtree: true });
		return () => observer.disconnect();
	}, []);
	return end;
}

/** What the eraser shows while the rail is up: the leftovers scanned, the confirm asked, and the clean's failures. */
function useLeftovers() {
	const { t } = useMessages(messages);
	const hold = useHeld(Leftovers, {}, []);
	const held = hold.kind === "ready" ? hold.held.plain : undefined;
	const action = useAction();
	const [report, setReport] = useState<LeftoverScan | undefined>(undefined);
	const [asking, setAsking] = useState(false);
	const [note, setNote] = useState<string | undefined>(undefined);
	// One scan per hold: the rail may redraw around it many times.
	const scanned = useRef<unknown>(undefined);
	useEffect(() => {
		if (held === undefined || scanned.current === held) return;
		scanned.current = held;
		void (async () => {
			const answer = await action.overlap((ctx) => held.scan({}, ctx));
			if (answer.kind === "done") setReport(answer.value);
		})();
	}, [held, action]);
	const folders = report?.folders.length ?? 0;
	return {
		visible: held !== undefined && report !== undefined && folders > 0,
		report,
		asking,
		note,
		ask: () => {
			setNote(undefined);
			setAsking(true);
		},
		close: () => setAsking(false),
		remove: async (ctx: Context) => {
			if (held === undefined) return;
			const cleaned = await held.clean({}, ctx);
			// What the machine refused stays a leftover: the scan says what is left, the note how many failed.
			setReport(await held.scan({}, ctx));
			setNote(cleaned.failed.length === 0 ? undefined : t("leftoversFailed", cleaned.failed.length));
		},
	};
}

/** The Coordinator's own composer is the entry point; a thread only has its normal Coding controls. */
function CoordinatorCleaner({ where }: ComposerButtonProps) {
	const enabled = useDrawingApp() === COORDINATOR_APP;
	const session = useWorkspace(enabled ? where.session : undefined, INFO);
	const parent = useWorkspace(
		session.kind === "ready" ? (session.held.data.info.parent ?? undefined) : undefined,
		INFO,
	);
	const workspace =
		parent.kind === "ready" && parent.held.data.info.kind === COORDINATOR_KIND && parent.held.can.move
			? parent.held.data.info.workspace
			: undefined;
	const owner = useWorkspace(workspace, ACTIVITY);
	return workspace !== undefined &&
		owner.kind === "ready" &&
		owner.held.data.activity.summary?.session === where.session ? (
		<DeleteArchived root={workspace} threadsOnly />
	) : null;
}

/** The existing Coding Archive also protects a Coordinator's own chat from a bulk deletion. */
function DeleteArchived({
	root,
	threadsOnly = false,
	portalTo,
}: {
	root: WorkspaceId;
	threadsOnly?: boolean;
	portalTo?: HTMLElement;
}) {
	const { t } = useMessages(messages);
	const archived = useArchived(root, SCREEN);
	const ready = archived.kind === "ready" ? archived : undefined;
	const rows = ready?.rows;
	const sessions = useMemo(
		() => (rows ?? []).filter((row) => row.kind === SessionWorkspace.name && (!threadsOnly || row.parent === root)),
		[rows, root, threadsOnly],
	);
	const parents = useMemo(() => [...new Set(sessions.map((row) => row.parent))], [sessions]);
	const params = useMemo(() => parents.map((workspace) => ({ workspace })), [parents]);
	const holds = useHeldEach(Workspace, params, INFO);
	const coordinated = useMemo(
		() =>
			params.filter((_, index) => {
				const hold = holds[index];
				return hold?.kind === "ready" && hold.held.data.info.kind === COORDINATOR_KIND;
			}),
		[holds, params],
	);
	const activities = useHeldEach(Workspace, coordinated, ACTIVITY);
	const jobs = useMemo(() => {
		const owned = new Map(
			coordinated.map(({ workspace }, i) => {
				const activity = activities[i];
				return [workspace, activity?.kind === "ready" ? activity.held.data.activity.summary?.session : undefined];
			}),
		);
		const moves = new Map(
			parents.map((workspace, i) => {
				const hold = holds[i];
				return [workspace, hold?.kind === "ready" ? hold.held.can.move : undefined];
			}),
		);
		return sessions.flatMap((row) => {
			const own = owned.get(row.parent);
			// Unknown ownership is not permission to delete; the recorded owner stays protected even if it was archived.
			if (owned.has(row.parent) && (typeof own !== "string" || own === "" || own === row.workspace)) return [];
			const move = moves.get(row.parent);
			return move === undefined ? [] : [{ workspace: row.workspace, move }];
		});
	}, [sessions, parents, holds, coordinated, activities]);
	const waitingOnRoles = [...holds, ...activities].some((hold) => hold.kind === "loading");
	const [phase, setPhase] = useState<Phase>("idle");
	const [moreBusy, setMoreBusy] = useState(false);
	const [note, setNote] = useState<string | undefined>(undefined);
	const loader = useAction();

	// While loading: pull every remaining page of the archive list, wait for the parents' holds, then ask once.
	useEffect(() => {
		if (phase !== "loading" || ready === undefined) return;
		if (ready.moreAfter) {
			if (moreBusy) return;
			setMoreBusy(true);
			void (async () => {
				const result = await loader.run((ctx) => ready.more(ctx));
				setMoreBusy(false);
				if (result.kind !== "done") setPhase("idle");
			})();
			return;
		}
		if (waitingOnRoles) return;
		if (jobs.length === 0) {
			setNote(t("nothing"));
			setPhase("idle");
			return;
		}
		setPhase("asking");
	}, [phase, ready, moreBusy, waitingOnRoles, jobs, loader, t]);

	const blocked = sessions.length - jobs.length;
	const removeAll = async (ctx: Context) => {
		for (const job of jobs) await job.move.removeWorkspace({ workspace: job.workspace }, ctx);
	};
	// Nothing archived here: no button (as an archived row has its Delete only when it exists).
	const shown = ready !== undefined && (sessions.length > 0 || ready.moreAfter);

	const button = shown && (
		<IconButton
			aria-label={t(threadsOnly ? "deleteThreads" : "deleteAll")}
			aria-busy={phase === "loading"}
			className={threadsOnly ? undefined : styles.clear}
			data-archive-cleaner-button=""
			density="compact"
			disabled={phase === "loading"}
			hierarchy="tertiary"
			style={threadsOnly ? undefined : { order: -1 }}
			onClick={() => {
				setNote(undefined);
				setPhase("loading");
			}}
		>
			<DeleteIcon />
		</IconButton>
	);
	return (
		<>
			{portalTo ? createPortal(button, portalTo) : button}
			{note !== undefined && <Text data-archive-cleaner-note="">{note}</Text>}
			{loader.error !== undefined && <ErrorLine text={loader.error} />}
			{phase === "asking" && (
				<ConfirmSheet
					title={t("confirmTitle", jobs.length)}
					text={blocked > 0 ? `${t("confirmText")} ${t("blockedNote", blocked)}` : t("confirmText")}
					act={t("confirmAct")}
					onConfirm={removeAll}
					onClose={() => setPhase("idle")}
					data={{ "data-archive-cleaner-confirm": "" }}
				/>
			)}
		</>
	);
}

/** Keep Coding's Archive entry points and owner-only machine cleanup. */
export function ArchiveCleanerButton({ root }: { readonly root: WorkspaceId }) {
	const { t } = useMessages(messages);
	const leftovers = useLeftovers();
	const end = useFoldEnd();
	return (
		<>
			{end !== null &&
				createPortal(
					leftovers.visible && (
						<IconButton
							aria-label={t("cleanLeftovers")}
							className={styles.clear}
							data-archive-cleaner-leftovers=""
							density="compact"
							hierarchy="tertiary"
							style={{ order: -2 }}
							onClick={leftovers.ask}
						>
							<InkEraserIcon />
						</IconButton>
					),
					end,
				)}
			{end !== null && <DeleteArchived root={root} portalTo={end} />}
			{leftovers.note !== undefined && <Text data-archive-cleaner-leftovers-note="">{leftovers.note}</Text>}
			{leftovers.visible && leftovers.asking && leftovers.report !== undefined && (
				<ConfirmSheet
					title={t("leftoversTitle", leftovers.report.folders.length)}
					text={t("leftoversText", formatBytes(leftovers.report.bytes))}
					act={t("leftoversAct")}
					onConfirm={leftovers.remove}
					onClose={leftovers.close}
					data={{ "data-archive-cleaner-leftovers-confirm": "" }}
				/>
			)}
		</>
	);
}
