# Reading Lens

Marks key outcomes, recommendations and limitations in completed Pi answers with a translucent green highlighter.

Switch **Reading Lens** on or off in Plugins. Reading Lens never calls a model itself. When Next Prompts is enabled it shares the analysis configured in **Your settings → Conversation helper**. By default this uses DeepSeek V4.1 Flash (low) on the latest question and reply plus up to two prior pairs. This sends text to the selected provider and incurs usage fees. Choose Local rules only to disable paid calls.

- With Next Prompts 0.5.0 or later, new model selections are stored as sentence positions in the session. Scrolling back, opening a session again, or loading more history never reruns the helper. Answers that predate this feature use local ranking if their model selections are no longer available.
- Applies after an answer finishes, including older visible answers. One-sentence replies, code blocks, headings, tables and quotations are left alone.
- A five-sentence reply gets at most one mark. Reading Lens limits total coverage to 30% of visible prose and 360 non-whitespace characters; for replies of two or three sentences, a single concise mark may cover up to 40% and 80 characters. Long, dense reports can show up to five distinct model-selected takeaways. Generic progress, repetition and overlong sentences are skipped, and an answer can have no marks.
- `rank.ts` matches live and saved selections to complete rendered sentences, including inline formatting. When no selection is available or none match, local English/Chinese rules look for a takeaway and a distinct caveat, up to two marks under the same limits. Position or a few bold words alone are not enough. These are reading hints, not a guarantee of importance.
- `web.tsx` contributes an `AnswerFoot` replacement that keeps the built-in controls. It uses Pi Roam 1.12's `data-transcript-*` markup and the browser's CSS Custom Highlight API, without editing messages or replacing Markdown nodes. Browsers without the API display normal text. Avoid running two plugins that replace the same footer.

The helper’s [endpoint-specific request packing](../peakyet-next-prompts/README.md#whole-conversation-direct-replies) applies to highlights and drafts together. Lens reads the shared result and its status, not the provider request. Saved highlights use the original reply’s sentence positions and history mode. Local rules need no inference; eligible project-completion analysis uses only the cleaned main-chat answer.

Reading Lens is hidden inside Projects threads. It still marks eligible replies in the main project chat and in ordinary sessions. Hover a recent answer’s time to see the helper status, even if it suggested no drafts.

Development: keep `peakyet-next-prompts/` alongside this directory for its contracts and shared conversation scope. Run `npm ci --ignore-scripts`, `npm run check`, `npm test`, `npm run test:page` (Chrome/Chromium). Rerun `npm ci --ignore-scripts` here after changing the sibling package so its packed local copy is up to date. Then use **Apply** on the Plugins page.
