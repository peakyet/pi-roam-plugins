# Changelog

## Unreleased

Hide reply helpers in Projects threads without changing the main project chat or ordinary conversations.

Include Schedule turns in shared model analysis and Q&A history for Next Prompts and Reading Lens.

Analyze eligible main-chat answers to successful thread completions automatically in Projects sessions, with no per-project switch. Send the cleaned main answer only, not the thread's report or Q&A history. Local rules only still disables extra calls.

## [0.6.0]

Let the helper select up to five highlights based on answer density. Keep the separate limit of two suggested prompts.

## [0.5.1]

Label sentences explicitly and exclude Markdown table rows from selectable highlights without renumbering stored answers.

## [0.5.0]

Save highlight positions per answer in its session, separately from the recent suggestions and usage cache.

## [0.4.3]

Show the model, per-call cost and cache percentage in a short tooltip. Keep brief warnings only when relevant.

## [0.4.2]

Handle incomplete helper results independently, use structured output for DeepSeek, reserve reasoning space and surface safe failure diagnostics.

## [0.4.1]

Resolve the global workspace before listing models in Conversation helper. Show loading or missing-provider feedback instead of silently displaying just the two built-in choices.

## [0.4.0]

Use the live model catalog including compatible endpoints. Add opt-in Whole conversation, bounded by the selected model’s input budget. Preserve earlier settings.

## [0.3.0]

Add ranked suggestions and highlights, a model switcher, configurable Q&A history and reported cache reads.

## [0.2.0]

Run a shared DeepSeek V4.1 Flash (low) analysis for eligible new replies. Show the suggestion source on hover and keep local rules as fallback.

## [0.1.1]

Move the suggestions directly above the prompt box.

## [0.1.0]

Suggests two context-sensitive follow-ups below the composer. Pick one to edit it as a draft, never to send it.
