import { Button, IconButton } from "@earendil-works/elanor-react";
import { defineFacet, Me, PI_WORKSPACE, sessionOf, Translations, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	type AppProps,
	appView,
	CalendarMonthIcon,
	ChevronLeftIcon,
	plugin,
	type RouteShape,
	useHeld,
	useLinks,
	useMe,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarTitle } from "@earendil-works/pi-roam/v1/web/chrome";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import {
	type ComposerButtonProps,
	composerPart,
	SessionParts,
	type SidePartProps,
	sidePart,
	useSessionSide,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { Board } from "./board.tsx";
import { coordinatorApp, useScheduleDestination } from "./destinations.ts";
import { schedulePlugin } from "./plugin.ts";
import styles from "./schedule.module.css";
import { SessionSchedule } from "./session.tsx";
import { Problem, ScheduleView } from "./task-row.tsx";

const ManagerApp = schedulePlugin.app("manager");
const ScheduleTab = plugin(schedulePlugin.name).sidePart<Mode>("schedule");
const messages = schedulePlugin.messages({ en: { title: "Schedule" } });
type Mode = "session" | "all" | "new";
function routeFor(start: Mode): RouteShape<Mode> {
	return {
		parse: ([piece, ...rest]) =>
			rest.length === 0 && (piece === undefined || piece === "session" || piece === "all" || piece === "new")
				? { value: piece ?? start, inner: [] }
				: undefined,
		format: (mode) => (mode === start ? [] : [mode]),
	};
}
const appRoute = routeFor("all");
const tabRoute = routeFor("session");
const manager = (mode: Mode) => ({ kind: "app", app: ManagerApp, piece: appRoute.format(mode) }) as const;

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(CodingRailSections, [
		{ slot: "header", part: schedulePlugin.id("manager-link"), order: 3, component: RailButton },
	]);
	self.contribute(SessionParts, [
		sidePart({
			token: ScheduleTab,
			title: messages.message("title"),
			icon: CalendarMonthIcon,
			component: Tab,
			route: tabRoute,
			tabs: "one",
			keepMounted: true, // Keep an inline draft when Chat is shown.
			// The add-view menu cannot hide an entry by role. The owner-only clock opens this tab.
			opens: "open",
		}),
	]);
	appView(self, {
		id: ManagerApp,
		title: messages.message("title"),
		icon: CalendarMonthIcon,
		component: App,
		route: appRoute,
		// Keep the owner-only entry points in Coding rather than advertise it to all users.
		listed: false,
	});
	composerPart(self, { slot: "controls", part: schedulePlugin.id("open"), component: Clock });
});

function RailButton({ root }: { root: WorkspaceId }) {
	const me = useMe();
	const route = useRoute();
	const links = useLinks();
	const target =
		route.kind === "target" || route.kind === "at" ? route.target : { kind: "workspace" as const, workspace: root };
	return me?.kind === "person" && me.owner ? (
		<Button hierarchy="tertiary" iconStart={<CalendarMonthIcon />} onClick={() => links.open(target, manager("all"))}>
			<span className={styles.railLabel}>Schedules</span>
		</Button>
	) : null;
}

function Clock({ where }: ComposerButtonProps) {
	const me = useMe();
	const side = useSessionSide();
	const links = useLinks();
	if (me?.kind !== "person" || !me.owner) return null;
	return (
		<IconButton
			aria-label="Schedule tasks"
			title="Schedule tasks"
			onClick={() => {
				if (where.session && side) side.open(ScheduleTab, "session");
				else
					links.open(
						{ kind: "workspace", workspace: where.session ?? where.workspace },
						manager(where.session ? "session" : "new"),
					);
			}}
		>
			{/* Pi 1.12 does not export a clock icon; its icon package is not a web host package. */}
			<svg
				width="18"
				height="18"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				strokeWidth="1.8"
				strokeLinecap="round"
				aria-hidden="true"
				focusable="false"
			>
				<circle cx="12" cy="12" r="9" />
				<path d="M12 6v6l4 2" />
			</svg>
		</IconButton>
	);
}

function Tab({ session, route }: SidePartProps<Mode>) {
	const place = useWorkspace(session, ["info"]);
	const workspace = place.kind === "ready" ? (place.held.data.info.parent ?? PI_WORKSPACE) : PI_WORKSPACE;
	return (
		<OwnerView mode={route.value} select={route.go}>
			{route.value === "session" ? (
				<SessionSchedule key={session} session={session} />
			) : (
				<Board
					workspace={workspace}
					creating={route.value === "new"}
					create={(open) => route.replace(open ? "new" : "all")}
				/>
			)}
		</OwnerView>
	);
}

function App({ route, path, focus }: AppProps<Mode>) {
	const links = useLinks();
	const place = path.at(-1);
	const destination = useScheduleDestination();
	const session = place?.kind === SessionWorkspace.name ? sessionOf(place.workspace) : undefined;
	const target = focus ?? { kind: "workspace", workspace: place?.workspace ?? PI_WORKSPACE };
	const back = destination((session ? path.at(-2) : place)?.kind);
	const mode = route.value === "session" && !session ? "all" : route.value;
	return (
		<>
			<TitleBarTitle title="Schedule" icon={<CalendarMonthIcon />} />
			<OwnerView
				mode={mode}
				select={session ? route.go : undefined}
				back={
					<Button hierarchy="tertiary" iconStart={<ChevronLeftIcon />} onClick={() => links.open(target, back)}>
						{session && target.kind === "workspace"
							? "Back to Chat"
							: back.app === coordinatorApp
								? "Back to Coordinator"
								: "Back to Coding"}
					</Button>
				}
			>
				{mode === "session" && session ? (
					<SessionSchedule key={session} session={session} />
				) : (
					<Board
						workspace={(session ? path.at(-2) : place)?.workspace ?? PI_WORKSPACE}
						creating={mode === "new"}
						create={(open) => route.replace(open ? "new" : "all")}
					/>
				)}
			</OwnerView>
		</>
	);
}

function OwnerView({
	mode,
	select,
	back,
	children,
}: {
	mode: Mode;
	select?: ((mode: Mode) => void) | undefined;
	back?: React.ReactNode;
	children: React.ReactNode;
}) {
	const caller = useHeld(Me, {}, ["me"]);
	const me = caller.kind === "ready" ? caller.held.data.me : undefined;
	const owner = me?.kind === "person" && me.owner;
	return (
		<ScheduleView scope={mode === "session" ? "session" : "all"}>
			{back && <div className={styles.actions}>{back}</div>}
			<header className={styles.viewHeader}>
				<h1>Schedule</h1>
				<p>Send prompts to a session’s main agent at a future time, even when this browser is closed.</p>
			</header>
			{owner ? (
				<>
					{select && (
						<fieldset className={`${styles.scope} ${styles.group}`} aria-label="Schedule scope">
							<Button
								hierarchy={mode === "session" ? "secondary" : "tertiary"}
								aria-pressed={mode === "session"}
								onClick={() => select("session")}
							>
								This session
							</Button>
							<Button
								hierarchy={mode !== "session" ? "secondary" : "tertiary"}
								aria-pressed={mode !== "session"}
								onClick={() => select("all")}
							>
								All schedules
							</Button>
						</fieldset>
					)}
					{children}
				</>
			) : caller.kind === "failed" ? (
				<Problem>{caller.error}</Problem>
			) : caller.kind === "loading" ? (
				<output>Checking Schedule access…</output>
			) : (
				<output>Schedule is available to Pi owners only.</output>
			)}
		</ScheduleView>
	);
}
