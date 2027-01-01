# Goal Brief — Inline widgets and documents in the conversation

**Problem**
When a session's agent makes a widget or a document, the person can see or use it only by opening a separate pane (verified: Pi Roam today shows a widget or document in the conversation as a mention/link that opens it in a pane). Leaving the conversation to do that breaks their place in it: they lose context, have to scroll back to re-find where they were, and switch back to the left sidebar. Reported by Feng in this session.

**Goal**
When a session's agent makes a widget or a document for a person, the person sees and uses it at once — operating the widget, reading the document — without leaving the conversation or losing their place in it.

**Facts**
- Staying in the thread, without switching back to the left sidebar, cannot be traded away.
- Seeing the result directly, in comfort, is what the person wants — not a summary or a link to open elsewhere.
- "Usable" means the widget's own controls work in place (tap a pad, press Play).
- Widgets and documents both matter (the person's stated wish); the minimum version covers both.
- The picture is the artifact under the turn in Amp's thread: the full artifact, readable and usable with zero clicks to expand.
- The agent decides what needs to be rendered: when there are several artifacts, the agent chooses which appear in the conversation and the rest stay reachable as mentions/links.
- The in-place copy is the one artifact, live: it follows newer versions, edits and shared state.
- The mention/link and opening in a pane on demand remain available; no pane opens by itself.
- Anyone who can open the session sees the inline items; interaction follows the artifact's own permissions.
- Keyboard and screen-reader use are required; narrow (phone) width is in scope, since there the conversation is the only pane.
- In-place items survive a page reload and a later revisit.
- Older, already-saved turns render the same way; other views (workspace pages, panes) keep working and share the artifact's state.
- A deleted artifact's old turn shows a short "unavailable" note; a widget used in an old turn changing shared state is acceptable.
- Lifespan: the promise holds until the conversation page or widget/document rendering changes.

**Assumptions / Unknowns**
Assumptions:
- "Artifact" = a Pi Roam widget (`pi.html-widgets.widget`) or a markdown document (`pi.markdown-documents.document`).
- "Conversation" = the session transcript as shown on a session's page.

Unknowns: none blocking the goal — how the agent decides what to render, and how the rendering is built, are left to the design.

**Parked methods / non-goals**
Parked methods: a plugin; "rendering inline in the transcript"; Amp's thread as the reference picture.
Non-goals for now: views other than the conversation (workspace pages, other apps, the left sidebar); how widgets and documents are made, versioned or stored; artifacts linked from another session; changing what the agent can make.

**Success test**
In a session, ask the agent for a small interactive widget (like a drum machine) and, in one go, for several documents — enough that the agent must decide what needs to be rendered. Then:
- What the agent chooses to render appears in the conversation itself, under the turn that made it: full text readable, widget controls live, zero clicks to expand — like the artifact under the turn in Amp's thread; none only as a link.
- The rest stay reachable as mentions/links; opening one in a pane on demand still works, and no pane opens by itself.
- The person taps the widget's controls and it responds (e.g. Play starts the beat); the person reads a document in place.
- The reply arrives without the view jumping: the person's reading position stays where it was, and they never switch to the left sidebar.
- After a page reload or a later revisit, the items still appear and work in place; in an older saved session they render the same way.
- It works with keyboard and screen reader, and at phone width.
