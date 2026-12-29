# Schedule

Pi owners: press the clock by Send on the start screen or in a session. On the start screen, saving creates a new session in the selected workspace. Choose the model inside Schedule; it uses the workspace’s default folder, not a temporary folder selection. Press Open scheduled session to visit it. The prompt waits until the scheduled time. Enter a prompt and a future time in your browser's timezone. Choose once or a fixed interval (1, 24 or 168 hours; local hour may shift with daylight saving). Reopen the clock or press Refresh for status. Pause, resume or delete your own tasks here. Up to 100 tasks per owner per session, including completed tasks.

## Schedule manager

Choose **Schedules** directly below **Search** in the Coding sidebar, or open the clock and choose **Schedule manager**. Select **New task**, choose a workspace, session model and inference effort, then enter a prompt, first run, and repeat interval. Saving creates a new session using that workspace’s default folder. The inference-effort selector shows only levels supported by the model. Models without reasoning use Off. The confirmation reads the model and effort back from the saved session. Existing conversations keep their current model and effort, which you can change in the conversation. For a task in an existing conversation, use its clock instead.

The manager uses a two-pane layout with a status sidebar and a single task list. It shows your own tasks across all sessions, with Upcoming, Paused, Failed and Completed filters. On narrow screens the filters become a horizontal strip. Search by prompt, filter by status, or use a session name to open its conversation. The board refreshes every 15 seconds while visible.

Edit a future prompt, time or repeat interval without deleting it. Saving an edit to a paused task keeps it paused. Resume, pause, or confirm deletion on the card. Completed means the one-time prompt was sent, not that the agent finished its work. Use **Clear completed** to remove your completed tasks across all sessions, regardless of the current search or filter. It does not affect upcoming, paused, sending or failed tasks, or delete any conversations or messages. For a failed delivery, check the transcript before creating a replacement.

## Agent access

The machine owner's agents can manage their schedules without a Schedule switch when their source session is unshared under Pi's current access rules. Schedule uses the machine owner Pi identifies (the owner-link account), not the first visitor or a previously stored grant. Pi authenticates the calling worker as its own session. The machine owner must be able to send in both the source and the target. Each operation checks Pi's live Share rosters for both the source workspace and its agent thing, including inherited roles. Access is denied if either roster is incomplete or shows another person, a group, or a different session's agents. An additional Pi owner is a separate identity: automatic access fails closed, not as whichever owner visited first. Neither an agent's input nor a legacy setting can select the schedule owner.

This follows **current** access, not who created a session, who wrote a message, or who used to have access. New and existing owner-only sessions are treated alike. If a previously shared session becomes owner-only, it can use automatic access again; past messages or incoming agent messages are untrusted context, not authority. If previous participants or incoming messages are a concern, use a new owner-only session rather than resuming that transcript. A target can be shared if Pi lets the owner send there. As with manually scheduled work, any prompt actually delivered into a shared conversation is visible there.

The session clock still offers **Agent access** as an explicit, same-session-only fallback. It is off by default and is only needed where automatic access does not apply. The owner who enabled it must still be allowed to send there. Switching it off revokes that fallback without cancelling any tasks. It does not turn off automatic access in unshared sessions.

Agents can call `schedule__list`, `schedule__add`, `schedule__edit`, `schedule__pause`, `schedule__resume`, and `schedule__delete` in Code Mode. Each returns `{ tasks }`. Use the task `id` from `list` to pause, resume, or delete. To edit, pass `{ before, draft }`, where `before` is the unchanged task record and `draft` holds the replacement `prompt`, `at`, and `repeat`. An edit is refused if the task changed since it was read.

```js
return await tools.schedule__add({
  prompt: "Review this week's notes and summarize open items.",
  at: Date.parse("2027-03-01T09:00:00-05:00"),
  repeat: "weekly",
});
```

`at` must be a future Unix timestamp in milliseconds, and `repeat` is `once`, `hourly`, `daily`, or `weekly`. Subagents with a restricted tool allowlist need the `schedule` namespace.

### Cross-session access

Use `schedule__sessions({})` to discover session IDs with accessible tasks, then pass `target: sessionId` to `schedule__list`, `schedule__add`, `schedule__edit`, `schedule__pause`, `schedule__resume`, or `schedule__delete`. Omit `target` to operate on the current session.

## Delivery and storage

The Pi server must run. After downtime, one overdue occurrence runs on restart, not the whole backlog. Resuming a paused repeating task skips missed occurrences; a past one-shot runs on resume. The plugin delivers a follow-up to the session's main agent, not a shell command. **Sent** means submitted, not successfully executed. Look in the conversation for results. Delivery failures stop the schedule; check the transcript before rescheduling. Deleting a task cannot retract a delivered prompt.

Normal model charges and tool access apply. Prompts become visible in the session when sent. Schedules are stored in `peakyet-schedule.sqlite` in the server data directory, outside Pi's managed backup. Delete schedules before removing a session. Turning off the plugin stops the clock but retains tasks.

Upgrading leaves any old cross-session switch table untouched but ignores it entirely, on or off. Existing tasks and session-local grants are retained. Do not roll back to the old cross-session implementation without accounting for its stored opt-in: an old enabled row becomes effective again on that version and grants access from shared sessions. Refresh any open Schedule manager after upgrading.
