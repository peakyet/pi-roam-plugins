# Changelog

## [Unreleased]

The session clock opens a native Schedule tab. The sidebar opens a non-modal manager in the same Pi window. Both use stacked task blocks and inline forms.

Agents can schedule prompts directly for a session’s subagent (thread): `schedule__add` and `schedule__edit` accept an optional `thread` (a subagent’s name), and delivery goes to that subagent instead of the session’s main agent, restoring an archived subagent when due. Missing or gone threads fail the task with a clear result and never fall back to the main agent. Task records include `thread`, and the Schedule UI shows a task’s thread target.

## [0.8.0]

The machine owner's unshared session agents can manage schedules across sessions using Pi's current access rules. Removed the old cross-session switch; the clock's local-only fallback remains.

## [0.7.1]

Added one-click cleanup for completed task history.

## [0.7.0]

Added opt-in cross-session schedule management and discovery for agents on the same Pi.

## [0.6.0]

Added session-scoped agent tools to list, add, edit, pause, resume, and delete scheduled tasks. Owners can grant or revoke agent access from the session clock.

## [0.5.1]

Fixed hover padding and font-weight overrides that resized New task. Replaced bright blue primary buttons with theme-aware neutral colors and added a geometry regression test.

## [0.5.0]

Added model-supported inference effort selection to task creation and saved-session confirmation.

## [0.4.0]

Redesigned the manager as a macOS-inspired utility window with a status sidebar, single task list, compact toolbar and responsive layout.

## [0.3.0]

Fixed composer dropdowns, confirmed saved models, and added New task with workspace and model selection to Schedule manager.

## [0.2.0]

Added a cross-session Schedule manager with prompt search, status filters and editing.

## [0.1.0]

Scheduled session prompts.
