// The inline artifacts plugin on a session's worker: one always-installed extension (`HarnessPlugins`) with the
// `inline-artifacts` prompt section and the `show` tool behind code mode. The tool checks each thing as a widget or
// document the agents may read, writes nothing, and answers `{ shown }`; the transcript's card reads the call's stored
// arguments to draw the artifacts in place.

import { agentTool, defineFacet, type IdOf, int, obj, Workspace } from "@earendil-works/pi-roam/v1";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { chord, defineExtension, section } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, getThingWith, HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { SHOW_MAX, SHOW_NAMESPACE, SHOW_TOOL, ShowArgs } from "./own.ts";
import { inlineArtifactsPlugin } from "./plugin.ts";

/** The built-in `open` tool's installed name, which opens a pane instead of drawing in the conversation. */
const OPEN_TOOL = agentTool(Workspace.name, "open");

/** What the model is told about showing artifacts in the conversation (English: prompts are never translated). */
export const SECTION_TEXT =
	`When you make a widget or a document in this session and the person should see it in the conversation, call ` +
	`\`${SHOW_TOOL}\`: \`await tools.${SHOW_TOOL}({ things: [{ thing, kind }] })\`, where \`kind\` is "widget" or ` +
	`"document" and \`thing\` is its id from the make's answer. It draws the live widget or document right in the ` +
	`conversation, with no click to open. Do not call \`${OPEN_TOOL}\` for the ones you show this way: that opens a ` +
	`separate pane. When you made several, pass only the most important ones (at most ${SHOW_MAX}); the others stay ` +
	"reachable as mentions and links.";

/** The extension always installed in the session's conversations. */
const EXTENSION = defineExtension({
	name: inlineArtifactsPlugin.id("agent"),
	namespace: {
		name: SHOW_NAMESPACE,
		description: "Show widgets and documents in the conversation.",
	},
	sections: [section("inline-artifacts", () => SECTION_TEXT)],
	tools: [showTool()],
});

export default defineFacet((_host, self) => {
	self.contribute(HarnessPlugins, [EXTENSION]);
});

/** `inline__artifacts__show`: draws the chosen widgets and documents in the conversation. */
function showTool() {
	return defineTool({
		name: SHOW_TOOL,
		description:
			`Shows widgets and documents in the conversation under the turn, live and with no click to open: pass the ` +
			`ones the person should see, most important first (at most ${SHOW_MAX}). Each must be a widget or document ` +
			"you may read. Answers `{ shown }`.",
		parameters: ShowArgs,
		structuredOutputSchema: obj({ shown: int() }),
		// Reads only: a replayed call checks the same things again and writes nothing.
		replay: "safe",
		execute: async ({ things }, _api, context) => {
			await chord(async (ctx) => {
				for (const { thing, kind } of things) {
					if (kind === "widget") {
						// A thing id is typed by the kind the call names; the kind's own tool opens it here.
						await getThingWith(WidgetKind, thing as IdOf<typeof WidgetKind>, "read", ctx);
					} else {
						await getThingWith(DocumentKind, thing as IdOf<typeof DocumentKind>, "read", ctx);
					}
				}
			}, context);
			return answered({ shown: things.length });
		},
	});
}
