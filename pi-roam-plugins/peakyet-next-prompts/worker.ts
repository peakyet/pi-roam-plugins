import { contribute, defineFacet, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import {
	admitBySessionAccess,
	GenerationTask,
	hook,
	recordUsage,
	WorkerBusy,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import { HeldThings, SessionHarness, SessionSettings, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { assess, instructions, turnInstructions } from "./analysis.ts";
import { type Insight, Insights } from "./contract.ts";
import { answeredReport, coordinatorAnswer, isCoordinatorChat } from "./coordinator-turn.ts";
import { Definitions } from "./definitions.ts";
import { HighlightStore, serveHighlights } from "./highlight-store.ts";
import { finalText, fitCurrent, packingFor, payload, previous, question } from "./history.ts";
import { completionBudget, request, resolveModel, sourceLabel } from "./inference.ts";
import { extension } from "./plugin.ts";
import { ALL, ANSWER_ONLY, modelKey, Options, target } from "./settings.ts";

const Results = extension.registry<Insight[], Insight[]>("results", { version: 2 });
export default defineFacet((host) => {
	serveHighlights(host);
	host.serve(Results, { compose: (table) => table[0]?.value ?? [] });
	host.serve(
		Insights,
		(_params, _principal, _admitted, self) => {
			const source = self.registry(Results);
			return { recent: () => self.derive([source], ([rows]) => rows) };
		},
		{ admit: admitBySessionAccess(Insights) },
	);
	contribute(host, extension.id("assistant"), (part) => {
		const settings = part.registry(SessionSettings);
		const holding = part.registry(HeldThings);
		const harness = part.registry(SessionHarness);
		const session = part.registry(WorkerRuntime).value.session;
		const archive = part.get(HighlightStore, {});
		const recent = part.writable<Insight[]>([]);
		const busy = part.writable(0);
		part.contribute(Results, recent);
		part.contribute(WorkerBusy, busy);
		const life = new AbortController();
		part.open(
			async () => life,
			(controller) => controller.abort(),
		);
		const publish = (row: Insight) =>
			recent.set([row, ...recent.value.filter((r) => r.entry !== row.entry)].slice(0, 20));
		const catalog = part.get(Definitions, { workspace: session });
		const adapters = part.registry(ModelProviderCode);
		const options = part.get(Options, {});
		thingHarness(part, ModelProvider, (things) => ({
			hooks: [
				hook(GenerationTask, {
					async onRunEnd(end, api, context) {
						const state = settings.value;
						const conversation = conversationKey(api.conversationId);
						const open = harness.value;
						if (
							!state?.known ||
							state.ended ||
							state.main !== conversation ||
							!open ||
							open.closing ||
							end.kind !== "answered" ||
							end.reason !== "answer" ||
							end.cut ||
							life.signal.aborted
						)
							return;
						if (recent.value.some((r) => r.entry === end.answer)) return;
						// No paid default if settings are unavailable. The server supplies Flash/2 for a new install.
						if (options.state.value.kind !== "live") return;
						const config = options.config.value;
						const choice = target(config.model, state.conversations.get(conversation)?.model ?? state.model);
						if (!choice) return;
						const held = things.find((t) => t.thing === choice.provider && t.granted.has("use"));
						const deadline = AbortSignal.timeout(config.history === ALL ? 90000 : 20000);
						const signal = AbortSignal.any([
							life.signal,
							deadline,
							...(context.abortSignal ? [context.abortSignal] : []),
						]);
						const ctx = withAbortSignal(signal, context);
						let row: Insight | undefined;
						let finished: Insight | undefined;
						let stage = "reading input";
						let failure = "";
						try {
							const first = await api.entry(end.first, ctx);
							const q = question(first, config.history === ALL);
							const completion = q === undefined;
							if (completion && !answeredReport(first, api.conversationId)) return;
							const stillCoordinator = () => {
								const now = settings.value;
								if (
									!now?.known ||
									now.ended ||
									now.main !== conversation ||
									open.closing ||
									harness.value !== open
								)
									return false;
								// Follow-chat can change providers without changing the helper settings.
								const current = target(config.model, now.conversations.get(conversation)?.model ?? now.model);
								return (
									current?.provider === choice.provider &&
									current.id === choice.id &&
									isCoordinatorChat(holding.value, session)
								);
							};
							const history = completion ? ANSWER_ONLY : config.history;
							const whole = history === ALL;
							stage = "reading reply";
							const final = completion
								? await coordinatorAnswer(api, end.first, end.answer, stillCoordinator, ctx)
								: finalText(await api.entry(end.answer, ctx), whole);
							// Recheck after awaited transcript reads before synchronously reserving the result slot.
							if (!final || signal.aborted || recent.value.some((r) => r.entry === end.answer)) return;
							row = {
								conversation,
								entry: end.answer,
								key: `a:${final.timestamp}`,
								phase: "pending",
								highlights: [],
								suggestions: [],
							};
							publish(row);
							busy.set(busy.value + 1);
							if (final.lines.join("").length < 12) {
								failure = "reply too short for analysis";
								return;
							}
							if (!held) {
								failure = "provider unavailable in this session";
								return;
							}
							stage = "resolving model";
							const resolved = await resolveModel(
								held,
								catalog,
								adapters.value.get(held.kind)?.value,
								choice.id,
								ctx,
								api.models,
							);
							if (!resolved) {
								failure = "model unavailable in this session";
								return;
							}
							const current = { q: q ?? "", a: final.lines };
							const { maxTokens } = completionBudget(resolved.model);
							const packing = packingFor(history, resolved.model.api, first);
							const budget = whole
								? fitCurrent(
										current,
										resolved.model.contextWindow,
										packing === "messages" ? turnInstructions : instructions,
										maxTokens,
									)
								: undefined;
							if (!current.a.length) {
								failure = "reply exceeds context budget";
								return;
							}
							stage = "reading Q&A history";
							const prior = await previous(api, end.first, history, ctx, budget, packing);
							signal.throwIfAborted();
							if (completion && !stillCoordinator()) {
								failure = "coordinator scope changed";
								return;
							}
							if (completion) {
								if (held.ref.state.value.kind !== "live" || !held.ref.granted.has("use")) {
									failure = "provider unavailable in this session";
									return;
								}
							}
							if (
								options.state.value.kind !== "live" ||
								modelKey(options.config.value.model) !== modelKey(config.model) ||
								options.config.value.history !== config.history
							) {
								failure = "settings changed";
								return;
							}
							const input = payload(history, prior, current, packing);
							stage = "requesting model";
							const { response, name } = await request(resolved, input, signal);
							stage = "processing response";
							const visible = response.content
								.filter((c) => c.type === "text")
								.map((c) => c.text)
								.join("");
							const { detail, notice, ...result } = assess(visible, current.a, response.stopReason);
							const usage = response.usage;
							const status = deadline.aborted
								? "timed out"
								: (notice ?? (budget?.trimmed ? "history trimmed" : undefined));
							const source = sourceLabel(name, usage, status);
							finished = { ...row, ...result, source };
							if (result.phase === "fallback" || response.stopReason !== "stop")
								console.warn(
									"Conversation helper:",
									detail,
									"output",
									usage.output,
									"reasoning",
									usage.reasoning,
									"visible chars",
									visible.length,
								);
							const indices = result.highlights
								.map((quote) => current.a.indexOf(quote))
								.filter((index) => index >= 0);
							if (indices.length && !life.signal.aborted) {
								try {
									await archive.save({ conversation, key: row.key, positions: { whole, indices } }, context);
								} catch {
									console.warn("Conversation helper: could not save highlight positions");
								}
							}
							stage = "recording usage";
							if (!open.closing && harness.value === open)
								await open.durable.commit(
									(tx) =>
										recordUsage(tx, api.conversationId, "models", `${choice.provider}/${choice.id}`, usage),
									context,
								);
						} catch {
							// Diagnostic categories only. Provider exceptions can contain headers, paths or reply text.
							failure = deadline.aborted
								? "helper timed out"
								: signal.aborted
									? "helper cancelled"
									: `failed while ${stage}`;
							if (!life.signal.aborted) console.warn("Conversation helper:", failure);
						} finally {
							if (row && !life.signal.aborted) {
								busy.set(busy.value - 1);
								publish(finished ?? { ...row, phase: "fallback", source: failure || `failed while ${stage}` });
							}
						}
					},
				}),
			],
		}));
	});
});
