# Schedule

Pi owners: press the clock by Send on the start screen or in a session. On the start screen, saving creates a new session in the selected workspace. Choose the model inside Schedule; it uses the workspace’s default folder, not a temporary folder selection. Press Open scheduled session to visit it. The prompt waits until the scheduled time. Enter a prompt and a future time in your browser's timezone. Choose once or a fixed interval (1, 24 or 168 hours; local hour may shift with daylight saving). Reopen the clock or press Refresh for status. Pause, resume or delete your own tasks here. Up to 100 tasks per owner per session, including completed tasks.

## Schedule manager

Choose **Schedules** directly below **Search** in the Coding sidebar, or open the clock and choose **Schedule manager**. Select **New task**, choose a workspace, session model and inference effort, then enter a prompt, first run, and repeat interval. Saving creates a new session using that workspace’s default folder. The inference-effort selector shows only levels supported by the model. Models without reasoning use Off. The confirmation reads the model and effort back from the saved session. Existing conversations keep their current model and effort, which you can change in the conversation. For a task in an existing conversation, use its clock instead.

The manager uses a two-pane layout with a status sidebar and a single task list. It shows your own tasks across all sessions, with Upcoming, Paused, Failed and Completed filters. On narrow screens the filters become a horizontal strip. Search by prompt, filter by status, or use a session name to open its conversation. The board refreshes every 15 seconds while visible.

Edit a future prompt, time or repeat interval without deleting it. Saving an edit to a paused task keeps it paused. Resume, pause, or confirm deletion on the card. Completed means the one-time prompt was sent, not that the agent finished its work. For a failed delivery, check the transcript before creating a replacement.

## Delivery and storage

The Pi server must run. After downtime, one overdue occurrence runs on restart, not the whole backlog. Resuming a paused repeating task skips missed occurrences; a past one-shot runs on resume. The plugin delivers a follow-up to the session's main agent, not a shell command. **Sent** means submitted, not successfully executed. Look in the conversation for results. Delivery failures stop the schedule; check the transcript before rescheduling. Deleting a task cannot retract a delivered prompt.

Normal model charges and tool access apply. Prompts become visible in the session when sent. Schedules are stored in `peakyet-schedule.sqlite` in the server data directory, outside Pi's managed backup. Delete schedules before removing a session. Turning off the plugin stops the clock but retains tasks.
