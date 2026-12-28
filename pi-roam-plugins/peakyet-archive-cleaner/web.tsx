// The archive cleaner's page facet: a trash button on the coding rail's Archive fold line that deletes every archived
// session at once.
//
// The coding plugin draws the Archive fold (`pi.coding.archive-section`) and gives no slot on its line, so the button is
// put beside the fold's chevron through a portal into the fold line's end (`[data-coding-archive-fold]`'s last child).
// Pressed, it loads every page of the archive list (`useArchived`), waits for each live parent's hold to say whether
// the reader has Move there, then asks once in a `ConfirmSheet`; the sheet's own call removes each archived session
// through its parent's `removeWorkspace` and shows any refusal itself. Only sessions are removed here (never archived
// projects or other places); a session whose parent gives no Move is left archived and said so in the confirm.

import { IconButton, Text } from "@earendil-works/elanor-react";
import { type Context, defineFacet, Translations, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ConfirmSheet,
	DeleteIcon,
	ErrorLine,
	useAction,
	useArchived,
	useHeldEach,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./button.module.css";
import { messages } from "./messages.ts";
import { archiveCleanerPlugin } from "./plugin.ts";

/** The archive list's screen: one of the page's own, so its hold serves every visit and the rail's Archive fold is apart. */
const SCREEN = { screen: archiveCleanerPlugin.id("archived") } as const;

/** The Archive fold line's dom attribute, from the coding plugin's `FoldLine` (`data-coding-archive-fold`). */
const FOLD = "[data-coding-archive-fold]";

export default defineFacet((_host, self) => {
	self.contribute(CodingRailSections, [
		{ slot: "body", part: archiveCleanerPlugin.id("section"), order: 91, component: ArchiveCleanerButton },
	]);
	self.contribute(Translations, messages.translations);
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

/** The Archive fold's trash button: delete every archived session the reader may delete, after one confirm. */
export function ArchiveCleanerButton({ root }: { readonly root: WorkspaceId }) {
	const { t } = useMessages(messages);
	const archived = useArchived(root, SCREEN);
	const ready = archived.kind === "ready" ? archived : undefined;
	const rows = ready?.rows;
	const sessions = useMemo(() => (rows ?? []).filter((row) => row.kind === SessionWorkspace.name), [rows]);
	const parents = useMemo(() => [...new Set(sessions.map((row) => row.parent))], [sessions]);
	const params = useMemo(() => parents.map((workspace) => ({ workspace })), [parents]);
	const holds = useHeldEach(Workspace, params, []);
	// What the reader may delete: each session whose parent gives Move there, with that parent's Move handle.
	const jobs = useMemo(
		() =>
			sessions.flatMap((row) => {
				const hold = holds[parents.indexOf(row.parent)];
				const move = hold?.kind === "ready" ? hold.held.can.move : undefined;
				return move === undefined ? [] : [{ workspace: row.workspace, move }];
			}),
		[sessions, parents, holds],
	);
	const waitingOnRoles = holds.some((hold) => hold.kind === "loading");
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

	return (
		<>
			{shown &&
				end !== null &&
				createPortal(
					<IconButton
						aria-label={t("deleteAll")}
						aria-busy={phase === "loading"}
						className={styles.clear}
						data-archive-cleaner-button=""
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
					</IconButton>,
					end,
				)}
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
