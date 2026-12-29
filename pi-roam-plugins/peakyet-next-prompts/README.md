# Next Prompts

Suggests two context-sensitive follow-ups above the prompt box. Pick one to edit it as a draft, never to send it.

Switch **Next Prompts** on or off in Plugins. In a session, wait for an answer and leave the draft empty. Select a chip to put the displayed text in the composer. Review or edit it, then press Send yourself. Suggestions disappear when the draft is nonempty or the agent is working.

## Your settings → Conversation helper

One set of personal settings applies across your sessions. The helper does not change the chat model. The provider and person in `personal.ts` set the original default and the owner. Default: DeepSeek V4.1 Flash (low) and the current Q&A plus two prior pairs. Upgrades keep saved choices.

**Helper model** lists chat models from Pi Roam’s global and open session catalogs, including compatible endpoints. Each selection keeps both provider ID and model ID. Follow chat model uses the session's choice for a separate call. Low effort is preferred, otherwise the lowest supported effort. Local rules only makes no extra requests. Permissions are checked per session, and an unavailable selection falls back to local rules, never a different paid model. For models not loaded into the chat pool, `definitions.ts` depends on the Pi Roam 1.12 worker definition protocol, including the revision for a bound provider. Recheck compatibility after upgrading Pi Roam.

The helper analyzes replies to the configured person and to owner-authorized Schedule jobs (`peakyet.schedule`). Both count toward Q&A history. Recurring jobs can incur a helper model call on each run.

Next Prompts is hidden inside Projects threads. The main project chat still shows suggestions, and its helper runs automatically for eligible thread completions; there is no separate switch. A registered thread's Pi-generated successful completion must start and be the only input of a completed main-chat run in a session that directly holds a live, readable **Projects** thing (`benv.projects.project`). Non-project sessions, ordinary messages between agents, failures and stops, and completions mixed into another input don't qualify.

For this trigger the helper sends only the cleaned final main-chat answer, regardless of the Q&A history setting. It never sends the thread report, thread transcript, or prior Q&A for this path, though the main answer itself can repeat details. This path does not add pairs to Q&A history. Each eligible answer can incur one extra request, with no automatic retries and the usual provider permissions. Choose **Your settings → Conversation helper → Local rules only** to turn off all extra helper calls.

**Q&A history** offers Answer only, Current Q&A, 2, 4 or 8 recent pairs, and Whole conversation. Bounded windows read at most 256 previous entries, stop at conversation/compaction or other sender boundaries, and shorten older pairs. The current question has up to 800 characters and the answer up to 80 sentences / 6,000 characters. Earlier pairs have at most 500 + 1,100 characters each.

**Whole conversation** is opt-in. It scans the same conversation’s available transcript, including personal exchanges before compaction, without the normal per-turn or page limits. Complete Q&A pairs are serialized oldest first. It skips other senders, summaries, tool results, reasoning and raw attachments. It does not cross into a fork parent. Existing prose filters still omit fenced code, quotes and URLs. When space is tight it prioritizes the newest complete pairs and reserves room for output and instructions, conservatively budgeting one UTF-8 byte per input token. A trimmed history is indicated in the suggestion tooltip. The helper does not create a second transcript.

**Question and answer text may be sent to the selected provider.** Basic masking is not a privacy guarantee. More context can cost more even on a cache hit. A growing conversation can reuse a stable prefix; the provider decides which tokens it caches.

## Shared analysis

`onRunEnd` requests both features at once, never on page load. The helper selects up to five distinct highlights according to the number of important takeaways, with no quota. It is also asked to compare up to six candidate prompts, returning up to two distinct drafts. It uses a stable system instruction and chronological JSON Lines so matching prefixes can be cached. Previous pairs rolling out, truncation, minimum prefix length and provider policies can limit hits. This is independent of the chat cache. A longer history can cost more. Hover a model-generated suggestion to see the model, cost and percentage of cached input tokens. Zero may also mean the provider did not report cache reads.

The worker uses Pi's provider permissions. No tools, no extra agent or chat messages. Reasoning calls have up to 3,072 output tokens including reasoning, non-reasoning calls up to 1,024, subject to provider limits. Direct DeepSeek chat completions use JSON mode. The timeout is 90 seconds for Whole conversation or 20 seconds otherwise; reported usage counts toward session spending. If unavailable, local rules take over without switching to another paid provider.

The last 20 results are in memory per session worker and visible under session Read permission. Model highlight selections are retained beyond this cache in the session store: only the conversation key, answer key, sentence indices and whole-mode flag are saved. The read-only per-answer lookup requires session Read. Scrolling or reopening never runs the model. Model answers may omit chips if no useful next step exists. Hover a button to see its source. On failure, unavailable model, old replies or a cold cache, English/Chinese rules in `prompts.ts` provide local choices. Suggestions are drafts, not instructions to trust or automatically send.

### Whole conversation: direct replies

The worker selects framing by API, not model name. All cleaned Q&A records remain user data, oldest first, never instructions. Only direct personal **Whole conversation** calls use the special framing below. Other history modes, Schedule triggers and answer-only project updates retain one user text. Reading Lens consumes the same result.

| Pi API | Request observed with mocked transport | Cache behavior and limits |
| --- | --- | --- |
| `openai-responses` | Leading developer (or system) instruction; one user message per pair. | Preserves [implicit message endings](https://developers.openai.com/api/docs/guides/prompt-caching). GPT-5.6+ needs at least 1,024 visible prefix tokens. |
| `anthropic-messages` | Separate `system`; one user message with one text block per pair. Newlines start subsequent blocks, so concatenation reproduces the same JSON Lines. | [Claude combines adjacent user turns](https://platform.claude.com/docs/en/api/messages/create). Pi already marks the system and final block as ephemeral. [Claude looks back up to 20 block positions](https://platform.claude.com/docs/en/build-with-claude/prompt-caching), including that last block. Earlier writes can now match. Minimums vary (e.g. 1,024–4,096 tokens); standard 5-minute writes cost 1.25× base input. No additional markers or longer lifetime requested. |
| `google-generative-ai`, `google-vertex` | `systemInstruction` plus one user `Content` with a JSON Lines text part. | [Gemini](https://ai.google.dev/gemini-api/docs/caching) and [Vertex](https://cloud.google.com/vertex-ai/generative-ai/docs/context-cache/context-cache-overview) document implicit prefix reuse, not a need for per-record parts. Eligibility, thresholds and policy vary. No explicit cache resource created. |
| `google-interactions` | `system_instruction` plus one `user_input` step, `store: false`. | Implicit only; no saved interaction or continuation. |
| `openai-completions` | System or developer instruction plus one user string. | [OpenAI Chat](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) and compatible gateways such as [DeepSeek](https://api-docs.deepseek.com/guides/kv_cache) differ. No universal message-boundary rule; leave compatibility controls to Pi. |

Other APIs keep the single JSON Lines string. The helper retains Pi’s `short` policy and sends no custom routing key. Mock requests verify Pi’s serialization, **not** gateway storage, billing or cache hits. In particular, an Anthropic-compatible gateway may merge blocks, ignore markers or omit usage fields. Pi normalizes provider cache reads (and Anthropic writes) separately; missing reads can appear as zero.

Development: `npm ci --ignore-scripts`, `npm run check`, `npm test`, `npm run test:page` (Chrome/Chromium). After editing this folder, use **Apply** on the Plugins page.

## Diagnostics

Hover a suggestion or, with Reading Lens enabled, the answer time to see the latest helper status. Completed calls show the model, USD cost per shared request and cache percentage. A tilde marks a catalog estimate rather than a provider-reported bill. Unpriced calls show Cost unavailable. A brief note appears for failures or trimmed history. There is no retrospective trace for older replies. The worker logs fixed failure categories and counts, not transcript data or raw responses. Results are transient, not a reason to replay an old call.

The helper accepts independently valid highlights and drafts. One good draft survives the rejection of another. Empty or unusable highlight selections use local sentence ranking. An explicit empty suggestions array signals that no follow-up is needed; malformed or missing suggestions use local choices. A truncated model response can still supply a complete highlight array, but never an incomplete draft. No automatic paid retries.
