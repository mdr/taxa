# Events: requirements

Status: agreed requirements; being built. Done: events in the API and CLI (`taxa event list`, `taxa event add`…); Today's events and the strip of days ahead; adding events in the web app; the event page (without comments or linked tasks yet). Next: the Week page. Mockups: https://claude.ai/artifact/RgwRLFL89un6N4XV8JQurL. Background and the wider
options considered are in the research report _Calendar and events for
Taxa_ (December 2026). [design.md](design.md) gets the settled parts once
they're built.

## Why

Taxa knows what you're doing, but not what's happening: a talk you've
booked, a parcel due between 10:00 and 14:00, a trip to Edinburgh. Those
sit in email or a separate calendar, so neither Today nor an agent asked
"what's on this week?" can see them. Events bring them into Taxa, next to
the tasks they affect.

## Events are not tasks

- **The rule:** if there's something to tick off, it's a task; if you just
  turn up or it just happens, it's an event. Taking the bins out is a
  (repeating) task; bin collection day or a weekly class is an event.
- Events are a separate type. They have no status and no ticking off. Each
  has a short ref in a series of its own, per installation like task numbers:
  the domain's prefix, `E` and the number, `P-E7`, so `P-47` and `P-E47` are
  different things. Like a task's, only the number counts: the event keeps
  its ref if it moves domain. Agents use it wherever they'd use an id.
- They share Taxa's plumbing with tasks: a **domain** (who can see it),
  **comments**, the **timeline with undo**, and **provenance** (who added
  or changed it, including agents acting for someone).
- A task can be **linked to an event** ("prepare slides" → the botany
  talk), so the event shows what's outstanding for it.

## What an event is

Title, optional notes and place, a domain, and two independent properties:

- **When**, one of:
  - a **time**, with an optional end (19:00; 10:00–14:00);
  - one or more **whole days** (Thursday; a weekend; 3–5 Dec; a week).
- **Firmness**:
  - **firm**: a commitment (the botany talk at 19:00, in Edinburgh 3–5 Dec);
  - **loose**: might happen, good to know (a delivery window, "the engineer
    may ring Thursday", "parcel sometime this week").

- **Place** links out: to the web address it has in it, if any (a link to
  join a call), otherwise to a Google Maps search for the text, on the
  event's page ("Map"), in Today's events and in `taxa event show`. Nothing
  is sent to Google until the link is followed. No embedded map.

So a delivery window is a loose timed event, and a note for a day is a
loose day event; neither needs a type of its own.

**Room to grow:** "when" is stored as a tagged value, so new shapes can be
added without changing existing events. Expected later: repeats and
approximate dates.

## Agents

- Agents can do anything with events that their person can, as with tasks.
- Whether an agent adds events by itself (say, a delivery window spotted in
  an email), asks first, or leaves them alone is up to the instructions it's
  given, not to Taxa's permissions.
- Taxa makes that safe to allow: each event shows who added it, every
  change is undoable from the timeline, and an agent can record where an
  event came from (an email's subject or a link).
- The `taxa` CLI and skill gain event commands, and guidance on adding
  events, alongside the existing task guidance.

## Seeing them

- **Today becomes the daily briefing.** It shows today's events above the
  tasks: firm timed events in order, loose ones as a lighter band, day
  events (e.g. "Edinburgh, day 2 of 3") at the top. Tasks linked to an
  event appear with it.
- **A glance ahead on Today:** a strip with the next few days' events and
  deadlines in brief ("Thu: botany talk · Fri: tax return due"). Built
  first.
- **A Week page** for planning, day by day, with the same events and tasks.
  Built after the strip; the strip links to it.
- Both read from one "what's happening in this date range" query, which
  agents use too.

## Not in v1 (wanted later)

- **Repeating events.** When added, occurrences are worked out from the
  rule, and only changed occurrences are stored ("this week's class is at
  20:00").
- **Reminders and notifications** ("botany talk in 30 minutes", "parcel
  window starts now"), and pushing the briefing out (email, phone).
- **Google Calendar.** Taxa owns its events. Later, perhaps manual import
  and export, or agents copying events across with a Google Calendar
  connector. Not an automatic two-way sync, and not the shared family
  calendar for now.
