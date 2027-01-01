// Session keeper's page facet: an Archive button at the end of every session row the reader may archive, the trash
// button on the coding rail's Archive fold line that deletes every archived session at once, and an eraser beside it
// that deletes the leftovers of deleted sessions.
//
// The coding plugin offers no slot on a rail row's end for a plugin's button: `CodingRailSections` only add sections,
// `CodingRailRows` gives a kind's icon, mark, line and menu actions, and `CodingRailActions` adds a row menu's item.
// So, as the Archive fold line's buttons already do, the row buttons are put at the row's end through a portal: into
// the desktop's reveal cell before ⋯ (`[data-coding-more]`'s parent, styled order -1), or after a phone's time in the
// line's cell. The place a session lives in comes from its level's `data-coding-level` (from its info for a pinned
// row); that place's `Workspace` hold gives the Move tick, the same check the rail's own Archive item makes. Pressed, the
// button archives the session through the parent's `archiveWorkspace` (leaving the session's page first where it shows
// it, as the rail's menu does) and shows a refusal below the row. Archived rows are never matched: they draw no live
// session row and their item has no `data-coding-row` link.
//
// Pressed, the trash button loads every page of the archive list (`useArchived`), waits for each live parent's hold to
// resolve and checks the parent kinds are still installed, then asks once in a `ConfirmSheet`. The sheet removes
// each archived session through its parent's `removeWorkspace` and shows any refusal itself. Archived projects and
// other places are never removed; sessions the reader can't move or whose parent kind is unavailable stay archived.
//
// The eraser holds `Leftovers` (This device's uploads and scratch folders no workspace has now: the Pi's owners only)
// and scans it once; while any is found it shows beside the trash, and its confirm removes them all through the same
// object, then scans again (a folder the machine refused stays, and a note says how many).

import { IconButton, Text, Tooltip } from "@earendil-works/elanor-react";
import {
	type Context,
	defineFacet,
	formatBytes,
	ThingKindsView,
	Translations,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ArchiveIcon,
	ConfirmSheet,
	DeleteIcon,
	ErrorLine,
	InkEraserIcon,
	useAction,
	useArchived,
	useHeld,
	useHeldEach,
	useLinks,
	useMessages,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections, type RailModel, type RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { type MouseEvent, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { archiveJobs } from "./archive-jobs.ts";
import styles from "./button.module.css";
import { messages } from "./messages.ts";
import { type LeftoverScan, Leftovers } from "./own.ts";
import { sessionKeeperPlugin } from "./plugin.ts";

/** The archive list's screen: one of the page's own, so its hold serves every visit and the rail's Archive fold is apart. */
const SCREEN = { screen: sessionKeeperPlugin.id("archived") } as const;
const INFO = ["info"] as const;
/** Only the parent's Move tick is read (no member of its info). */
const NO_READ = [] as const;
const KINDS = ["workspaceKinds"] as const;

/** The Archive fold line's dom attribute, from the coding plugin's `FoldLine` (`data-coding-archive-fold`). */
const FOLD = "[data-coding-archive-fold]";
/** A live session row's item: in the tree, or in the Pinned section (which hides its session from the tree). */
const ROW_ITEM = "[data-coding-item-of='session'], [data-coding-pinned-item]";

/** What the button's sweep stands for: idle, loading the rest of the archive list, or asking to delete. */
type Phase = "idle" | "loading" | "asking";

/** Where a session row's Archive button goes: before ⋯ in a desktop row's reveal cell, after the time in a phone's cell. */
type RowPlace = "reveal" | "cell";

/** A live session row in the rail where the button can show, and the element it portals into. */
type RowTarget = {
	readonly key: number;
	readonly session: WorkspaceId;
	/** The place the session lives in, when its level says it (a tree row); a pinned row reads it from its info. */
	readonly parent: WorkspaceId | undefined;
	readonly target: HTMLElement;
	readonly item: HTMLElement;
	readonly place: RowPlace;
};

export default defineFacet((_host, self) => {
	self.contribute(CodingRailSections, [
		{ slot: "body", part: sessionKeeperPlugin.id("section"), order: 91, component: SessionKeeperSection },
	]);
	self.contribute(Translations, messages.translations);
});

/**
 * The box the Archive fold's buttons portal into: the fold line's end (its chevron's span), or `null` until the rail
 * draws the fold. Watches the document while mounted, as the rail may redraw the fold line under it.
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

/**
 * The live session rows the rail draws now: each row's own line, its end's portal target (the desktop reveal cell or
 * the phone cell), and the item its refusal shows under. Watches the document while mounted, as rows open, close,
 * load another page or move between the desktop rail and the phone drawer. Only what changed is a new list, so a row
 * that is only redrawn (or our own button added) sends nothing.
 */
function useRowTargets(): readonly RowTarget[] {
	const [rows, setRows] = useState<readonly RowTarget[]>([]);
	useEffect(() => {
		const keys = new WeakMap<Element, number>();
		let nextKey = 0;
		const keyOf = (item: Element) => {
			let key = keys.get(item);
			if (key === undefined) {
				key = nextKey++;
				keys.set(item, key);
			}
			return key;
		};
		// The rail's own subtree: the transcript's stream of updates beside it is none of this scanner's.
		const scope = document.querySelector<HTMLElement>("[data-coding-rail]") ?? document.body;
		const scan = () => {
			const found: RowTarget[] = [];
			for (const item of scope.querySelectorAll<HTMLElement>(ROW_ITEM)) {
				const link = item.querySelector<HTMLElement>("[data-coding-row]");
				const session = link?.getAttribute("data-coding-row");
				if (link === null || session === null || session === undefined) continue;
				// A nested row of another item isn't this item's row.
				if (link.closest(ROW_ITEM) !== item) continue;
				const line = link.parentElement;
				const more = line?.querySelector<HTMLElement>("[data-coding-more]");
				if (line === null || line === undefined || more === null || more === undefined) continue;
				// Desktop: ⋯ sits in the reveal cell (`.reveal`), inside the end's cell. Phone: ⋯ is the end's own
				// after-button, so the cell is its previous sibling (the time's box).
				const desktop = more.parentElement !== line.lastElementChild;
				const target = desktop ? more.parentElement : more.previousElementSibling;
				if (!(target instanceof HTMLElement)) continue;
				const level = item.closest<HTMLElement>("[data-coding-level]");
				const parent = item.hasAttribute("data-coding-pinned-item")
					? undefined
					: ((level?.getAttribute("data-coding-level") as WorkspaceId | null) ?? undefined);
				found.push({
					key: keyOf(item),
					session: session as WorkspaceId,
					parent,
					target,
					item,
					place: desktop ? "reveal" : "cell",
				});
			}
			setRows((before) => {
				const same =
					before.length === found.length &&
					before.every((row, at) => {
						const next = found[at];
						return (
							next !== undefined &&
							row.key === next.key &&
							row.session === next.session &&
							row.parent === next.parent &&
							row.target === next.target &&
							row.item === next.item &&
							row.place === next.place
						);
					});
				return same ? before : found;
			});
		};
		scan();
		const observer = new MutationObserver(scan);
		observer.observe(scope, {
			childList: true,
			subtree: true,
			attributes: true,
			attributeFilter: ["data-coding-row", "data-coding-more"],
		});
		return () => observer.disconnect();
	}, []);
	return rows;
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

/**
 * Where a press hands the keyboard once its row is gone: the next live session row, else the one before, else the
 * Archive line (none in a rail without either).
 */
function neighborRow(button: HTMLElement): HTMLElement | null {
	const item = button.closest<HTMLElement>(ROW_ITEM);
	const link = item?.querySelector<HTMLElement>("[data-coding-row]");
	if (link === undefined || link === null) return document.querySelector<HTMLElement>(FOLD);
	const links = [...document.querySelectorAll<HTMLElement>("[data-coding-row]")];
	const at = links.indexOf(link);
	if (at === -1) return document.querySelector<HTMLElement>(FOLD);
	return links[at + 1] ?? links[at - 1] ?? document.querySelector<HTMLElement>(FOLD);
}

/**
 * Closes the coding app's phone drawer when it is open, before the page leaves the open session. Its sheet belongs to the
 * app's frame, not this plugin, so its own Escape dismissal does it: the drawer's entry is traversed back first, and
 * the replace queued behind that traversal takes the session's own entry, as the rail's own Archive item does.
 */
function closePhoneDrawer(): void {
	const drawer = document.querySelector<HTMLElement>("[data-coding-drawer]");
	if (drawer === null) return;
	drawer.dispatchEvent(
		new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }),
	);
}

/** One session row's Archive button: archive it in one click, with the rail menu's permission, leave and refusal. */
function RowArchive({
	session,
	parent,
	target,
	item,
	place,
	model,
}: {
	readonly session: WorkspaceId;
	readonly parent: WorkspaceId;
	readonly target: HTMLElement;
	readonly item: HTMLElement;
	readonly place: RowPlace;
	readonly model: RailModel;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const links = useLinks();
	const hold = useWorkspace(parent, NO_READ);
	const move = hold.kind === "ready" ? hold.held.can.move : undefined;
	// `useSelected` reads only the row's kind and workspace; the rail's row itself isn't ours to read here.
	const row = useMemo(() => ({ kind: "workspace", workspace: session }) as unknown as RailRow, [session]);
	const selected = model.state.useSelected(row);
	if (move === undefined || session === model.root) return null;
	const archive = (event: MouseEvent<HTMLButtonElement>) => {
		event.preventDefault();
		event.stopPropagation();
		const button = event.currentTarget;
		const focused = document.activeElement === button;
		const neighbor = focused ? neighborRow(button) : null;
		if (selected) {
			closePhoneDrawer();
			links.replace({ kind: "workspace", workspace: parent });
		}
		void action
			.run((ctx) => move.archiveWorkspace({ workspace: session, archived: true }, ctx))
			.then((result) => {
				if (result.kind !== "done" || !focused) return;
				// The row went: hand the keyboard to the row next to it, as the rail's own Archive does.
				requestAnimationFrame(() => {
					if (document.activeElement !== document.body) return;
					const next = neighbor?.isConnected ? neighbor : document.querySelector<HTMLElement>(FOLD);
					next?.focus();
				});
			});
	};
	return (
		<>
			{createPortal(
				<Tooltip.Root>
					<Tooltip.Trigger
						render={
							<IconButton
								aria-busy={action.pending || undefined}
								aria-label={t("archive")}
								className={`${styles.archive} ${place === "cell" ? styles.cellArchive : ""}`}
								data-session-keeper-archive={session}
								density="compact"
								disabled={action.pending}
								hierarchy="tertiary"
								onClick={archive}
								onPointerDown={(event) => event.stopPropagation()}
								style={place === "reveal" ? { order: -1 } : undefined}
							/>
						}
					>
						<ArchiveIcon />
					</Tooltip.Trigger>
					<Tooltip.Portal>
						<Tooltip.Positioner side="top">
							<Tooltip.Popup data-session-keeper-tip="">{t("archive")}</Tooltip.Popup>
						</Tooltip.Positioner>
					</Tooltip.Portal>
				</Tooltip.Root>,
				target,
			)}
			{action.error !== undefined && createPortal(<ErrorLine text={action.error} />, item)}
		</>
	);
}

/** A pinned session's row button: its parent isn't in the DOM, so its own info says where it lives. */
function PinnedRowArchive(props: {
	readonly session: WorkspaceId;
	readonly target: HTMLElement;
	readonly item: HTMLElement;
	readonly place: RowPlace;
	readonly model: RailModel;
}) {
	const hold = useWorkspace(props.session, INFO);
	const info = hold.kind === "ready" ? hold.held.data.info : undefined;
	if (info === undefined || !info.present || info.parent === null) return null;
	return <RowArchive {...props} parent={info.parent} />;
}

/** One live session row's Archive button, tree or pinned. */
function SessionRowArchive({ row, model }: { readonly row: RowTarget; readonly model: RailModel }) {
	if (row.parent === undefined)
		return (
			<PinnedRowArchive item={row.item} model={model} place={row.place} session={row.session} target={row.target} />
		);
	return (
		<RowArchive
			item={row.item}
			model={model}
			parent={row.parent}
			place={row.place}
			session={row.session}
			target={row.target}
		/>
	);
}

/** The rail section: the fold's trash and eraser buttons, and every live session row's Archive button. */
export function SessionKeeperSection({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const leftovers = useLeftovers();
	const rows = useRowTargets();
	const archived = useArchived(root, SCREEN);
	const ready = archived.kind === "ready" ? archived : undefined;
	const archivedRows = ready?.rows;
	const sessions = useMemo(
		() => (archivedRows ?? []).filter((row) => row.kind === SessionWorkspace.name),
		[archivedRows],
	);
	const parents = useMemo(() => [...new Set(sessions.map((row) => row.parent))], [sessions]);
	const params = useMemo(() => parents.map((workspace) => ({ workspace })), [parents]);
	const holds = useHeldEach(Workspace, params, INFO);
	const kinds = useHeld(ThingKindsView, sessions.length > 0 ? {} : undefined, KINDS);
	const registered = kinds.kind === "ready" ? kinds.held.data.workspaceKinds : undefined;
	const { jobs, blocked } = useMemo(
		() => archiveJobs(sessions, parents, holds, registered),
		[sessions, parents, holds, registered],
	);
	const checkingParents = kinds.kind === "loading" || holds.some((hold) => hold.kind === "loading");
	const [phase, setPhase] = useState<Phase>("idle");
	const [moreBusy, setMoreBusy] = useState(false);
	const [note, setNote] = useState<string | undefined>(undefined);
	const loader = useAction();
	const end = useFoldEnd();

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
		if (checkingParents) return;
		if (jobs.length === 0) {
			setNote(t("nothing"));
			setPhase("idle");
			return;
		}
		setPhase("asking");
	}, [phase, ready, moreBusy, checkingParents, jobs, loader, t]);

	const removeAll = async (ctx: Context) => {
		for (const job of jobs) await job.move.removeWorkspace({ workspace: job.workspace }, ctx);
	};
	// Nothing archived here: no button (as an archived row has its Delete only when it exists).
	const shown = ready !== undefined && (sessions.length > 0 || ready.moreAfter);

	return (
		<>
			{rows.map((row) => (
				<SessionRowArchive key={row.key} model={model} row={row} />
			))}
			{end !== null &&
				createPortal(
					<>
						{leftovers.visible && (
							<IconButton
								aria-label={t("cleanLeftovers")}
								className={styles.clear}
								data-session-keeper-leftovers=""
								density="compact"
								hierarchy="tertiary"
								// Before the trash button and the fold's chevron (both appended after it).
								style={{ order: -2 }}
								onClick={leftovers.ask}
							>
								<InkEraserIcon />
							</IconButton>
						)}
						{shown && (
							<IconButton
								aria-label={t("deleteAll")}
								aria-busy={phase === "loading"}
								className={styles.clear}
								data-session-keeper-button=""
								density="compact"
								disabled={phase === "loading"}
								hierarchy="tertiary"
								// Before the fold's chevron (the DOM node is appended after it).
								style={{ order: -1 }}
								onClick={() => {
									setNote(undefined);
									setPhase("loading");
								}}
							>
								<DeleteIcon />
							</IconButton>
						)}
					</>,
					end,
				)}
			{note !== undefined && <Text data-session-keeper-note="">{note}</Text>}
			{leftovers.note !== undefined && <Text data-session-keeper-leftovers-note="">{leftovers.note}</Text>}
			{loader.error !== undefined && <ErrorLine text={loader.error} />}
			{phase === "asking" && (
				<ConfirmSheet
					title={t("confirmTitle", jobs.length)}
					text={blocked > 0 ? `${t("confirmText")} ${t("blockedNote", blocked)}` : t("confirmText")}
					act={t("confirmAct")}
					onConfirm={removeAll}
					onClose={() => setPhase("idle")}
					data={{ "data-session-keeper-confirm": "" }}
				/>
			)}
			{leftovers.visible && leftovers.asking && leftovers.report !== undefined && (
				<ConfirmSheet
					title={t("leftoversTitle", leftovers.report.folders.length)}
					text={t("leftoversText", formatBytes(leftovers.report.bytes))}
					act={t("leftoversAct")}
					onConfirm={leftovers.remove}
					onClose={leftovers.close}
					data={{ "data-session-keeper-leftovers-confirm": "" }}
				/>
			)}
		</>
	);
}
