// Names and constants only this plugin's facets share (no other plugin imports them).

import { livePagePlugin } from "./plugin.ts";

/** The route serving the live page and the files beside it: `/x/peakyet.live-page/live/…`. */
export const LIVE_PATH = livePagePlugin.route("live");

/** The one project this plugin works for: live preview and asking work only for files below it. */
export const PROJECT_ROOT = "/home/chun/work/peakyet";

/** What the page's bridge stamps on its messages to Pi's page. */
export const BRIDGE_SOURCE = "peakyet-live-page";

/** Whether full path `path` (as given, before links are resolved) lies inside the project. */
export function inProject(path: string): boolean {
	return path === PROJECT_ROOT || path.startsWith(`${PROJECT_ROOT}/`);
}
