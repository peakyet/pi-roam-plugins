import type { Api, Context, Model, Provider, Reference } from "@earendil-works/pi-roam/v1";
import type { ModelId, ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import {
	createModels,
	getSupportedThinkingLevels,
	type Models,
	mergeHeaders,
	type Usage,
} from "@earendil-works/pi-roam/v1/worker";
import type { InterfaceHeld } from "@earendil-works/pi-roam/v1/worker/harness";
import type { ModelProviderRequests } from "@earendil-works/pi-roam/v1/worker/providers";
import { instructions, turnInstructions } from "./analysis.ts";
import type { Definitions } from "./definitions.ts";
import type { Payload } from "./history.ts";

type CallUsage = Pick<Usage, "input" | "cacheRead" | "cacheWrite"> & {
	cost?: Pick<Usage["cost"], "total" | "totalFromProvider">;
};

/** Use the same USD total Pi records. Reasoning is already included in output. */
function costLabel(cost: CallUsage["cost"]) {
	if (!cost || !Number.isFinite(cost.total) || cost.total < 0 || (cost.total === 0 && !cost.totalFromProvider))
		return "Cost unavailable";
	if (cost.total === 0) return "$0.00";
	if (cost.total < 0.0001) return "<$0.0001";
	return `${cost.totalFromProvider ? "" : "~"}$${cost.total.toFixed(4)}`;
}

export function sourceLabel(name: string, usage: CallUsage, notice?: string) {
	const total = usage.input + usage.cacheRead + usage.cacheWrite;
	let cache: string | undefined;
	if (total > 0) {
		// Pi normalizes omitted cache-read counts to zero on some providers.
		const percent = (100 * usage.cacheRead) / total;
		cache = percent === 0 ? "0% cached or unreported" : `${percent < 1 ? "<1" : Math.round(percent)}% cached`;
	}
	return [name, costLabel(usage.cost), cache, notice].filter(Boolean).join(" · ");
}

/** Use the already-held model when possible. Otherwise resolve this exact pair
 * through the worker's model catalog and the provider's registered adapter.
 * The page supplies neither endpoints nor request options nor authentication. */
export async function resolveModel(
	held: InterfaceHeld<typeof ModelProvider>,
	catalog: Reference<typeof Definitions>,
	adapter: ModelProviderRequests | undefined,
	id: string,
	ctx: Context,
	pool: Models,
) {
	const provider = held.thing;
	const active = pool.getModel(provider, id);
	if (active) return { models: pool, model: active };
	if (!adapter || adapter.kind !== held.kind || !held.granted.has("use")) return;
	const result = await catalog.definition?.({ provider, model: id as ModelId }, ctx);
	if (!result) return;
	const defined = result.definition as Model<Api> | undefined;
	if (
		!defined ||
		defined.id !== id ||
		(defined.type !== undefined && defined.type !== "chat") ||
		!defined.baseUrl ||
		!defined.contextWindow
	)
		return;
	const code = await adapter.load();
	const { headers, ...rest } = defined;
	const model = { ...rest, provider: code.id };
	const models = createModels();
	const client: Provider = {
		...code,
		getModels: () => [model],
		auth: {
			apiKey: {
				name: code.name,
				resolve: async () => {
					ctx.abortSignal?.throwIfAborted();
					const binding = result.kind === "bound" ? { model: id as ModelId, revision: result.revision } : {};
					const grant = await held.ref.authorize?.(binding, ctx);
					if (!grant) return undefined;
					return { ...grant, auth: { ...grant.auth, headers: mergeHeaders(headers, grant.auth.headers) } };
				},
			},
		},
	};
	models.setProvider(client);
	return { models, model };
}
// Reasoning and visible JSON share the provider's completion limit. Leave room
// for both without increasing the non-reasoning limit or adding retries.
export function completionBudget(model: Model<Api>) {
	const levels = getSupportedThinkingLevels(model);
	const effort = levels.includes("low") ? "low" : (levels[0] ?? "off");
	const maxTokens = Math.min(model.maxTokens, effort === "off" ? 1024 : 3072);
	return { effort, maxTokens };
}
export async function request(
	{ models, model }: { models: Models; model: Model<Api> },
	content: Payload,
	signal: AbortSignal,
) {
	const { effort, maxTokens } = completionBudget(model);
	const turns = Array.isArray(content) ? content : [typeof content === "string" ? content : content.blocks];
	const response = await models.completeSimple(
		model,
		{
			systemPrompt: Array.isArray(content) ? turnInstructions : instructions,
			messages: turns.map((turn) => ({ role: "user", content: turn, timestamp: Date.now() })),
		},
		{
			...(effort === "off" ? {} : { reasoning: effort }),
			maxTokens,
			...(model.api === "openai-completions" && model.baseUrl === "https://api.deepseek.com"
				? { samplingParams: { response_format: { type: "json_object" } } }
				: {}),
			maxRetries: 0,
			signal,
			disableContinuation: true,
			cacheRetention: "short",
		},
	);
	return { response, name: model.name };
}
