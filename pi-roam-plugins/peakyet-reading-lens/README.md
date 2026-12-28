# Reading Lens

Marks key outcomes, recommendations and limitations in completed Pi answers with a translucent green highlighter.

Switch **Reading Lens** on or off in Plugins. Reading Lens never calls a model itself. When Next Prompts is enabled it shares the analysis configured in **Your settings → Conversation helper**. By default this uses DeepSeek V4.1 Flash (low) on the latest question and reply plus up to two prior pairs. This sends text to the selected provider and incurs usage fees. Choose Local rules only to disable paid calls.

- With Next Prompts 0.5.0 or later, new model selections are stored as sentence positions in the session. Scrolling back, opening a session again, or loading more history never reruns the helper. Answers that predate this feature use local ranking if their model selections are no longer available.
- Applies after an answer finishes, including older visible answers. Very short answers, code blocks, headings, tables and quotations are left alone.
- `rank.ts` maps selected sentences to rendered text, including inline formatting. When the helper returned no highlights or no result is available, it scores sentences locally using position, emphasis and English/Chinese cues. The model may choose up to five distinct highlights based on the answer. The local fallback marks up to two sentences, favoring a takeaway and a distinct caveat. These are hints, not a guarantee of importance.
- `web.tsx` contributes an `AnswerFoot` replacement that keeps the built-in controls. It uses Pi Roam 1.12's `data-transcript-*` markup and the browser's CSS Custom Highlight API, without editing messages or replacing Markdown nodes. Browsers without the API display normal text. Avoid running two plugins that replace the same footer.

Hover a recent answer’s time to see the helper status, even if it suggested no drafts.

Development: keep `peakyet-next-prompts/` alongside this directory for its contract package. Run `npm ci --ignore-scripts`, `npm run check`, `npm test`, `npm run test:page` (Chrome/Chromium). After editing this folder, use **Apply** on the Plugins page.
