// app/help/monitor.ts — the Monitor section of the in-app manual.
// Day 5b split (see scripts/dev/split-help-topics.py).
// Topics: mission, health, activity, autonomy, taste, seats, okr, alerts, feed, insights, runs, budget, timeline
//
// Each file exports a Record<string, HelpTopic> with just the
// topics that fall under the Monitor section. The aggregator in
// help.ts spreads all six into the single HELP record. Topics
// remain plain data so they stay testable and tree-shakeable;
// <HelpDrawer> owns all presentation.

import type { HelpTopic } from "./types";

export const Monitor: Record<string, HelpTopic> = {

  mission: {
    title: "Home",
    intro:
      "The day so far, what waits for you, and the place to ask for the next thing. It updates by itself when work starts or ends.",
    sections: [
      {
        heading: "The day strip",
        items: [
          { term: "A mark", desc: "One run, at the hour it ran, in its agent's colour. Press it to open the run. A number in it means several runs too close together to draw apart; press it to pick one." },
          { term: "A dashed circle", desc: "Work that a schedule has planned for later today." },
          { term: "A red edge", desc: "The run failed. Open it to read why." },
          { term: "The line", desc: "Where the day is now: work done lies before it, planned work after it." },
          { term: "A face", desc: "An agent. Its shape and colour never change; its eyes say whether it works, rests, sleeps, asks for you or has a problem. Press it to open the agent." },
        ],
      },
      {
        heading: "Needs you",
        items: [
          { term: "Approve / Deny", desc: "An agent wants to do something it may only do with your yes. Your answer counts for this one request." },
          { term: "Flagged", desc: "Something from the last hour that went wrong and needs a look. The card is gone when nothing waits." },
        ],
      },
      {
        heading: "Spending and system",
        items: [
          { term: "Spent today", desc: "What every run together has cost today, and the daily limit. Agents stop when the limit is reached; you can change it here." },
          { term: "Events in the last minute", desc: "How busy the daemon is. Zero for a while is normal when nobody works." },
          { term: "Version", desc: "The version and build of the daemon that answers this page." },
        ],
      },
    ],
    related: [
      { id: "runs", label: "Runs" },
      { id: "feed", label: "Live Stream" },
      { id: "timeline", label: "Timeline" },
    ],
  },

  autonomy: {
    title: "Autonomy",
    intro:
      "What the daemon did on its own initiative — schedules firing, standing orders, skill lifecycle, completion checks, pulse briefings — plus the controls that tune that initiative.",
    sections: [
      {
        heading: "The timeline",
        items: [
          {
            term: "Category chips",
            desc: "Filter the curated, newest-first feed by source: schedule, standing, assure, skill, pulse, or board. Each chip carries the count, so a bucket's size is visible before you open it.",
          },
          {
            term: "Rows",
            desc: "One row per event — what kind of thing it was, what happened, what it said, when, and whose it was. In the V2 console the feed is a table; the legacy console lists the same events as cards.",
          },
          {
            term: "Folded bursts",
            desc: "Identical consecutive events fold into one row with a ×N badge — a batch of sixteen skills promoted at boot is one line, not sixteen.",
          },
        ],
      },
      {
        heading: "Tuning the pulse",
        items: [
          {
            term: "Pause / resume / beat now",
            desc: "Stop or restart the autonomous heartbeat, or fire a single beat on demand — \"beat now\" works even while paused.",
          },
          {
            term: "Cadence & proactivity",
            desc: "Set how often the pulse beats (10s to 1h) and how chatty the daemon should be (quiet / balanced / chatty). Live-tuned; resets to defaults on restart.",
          },
          {
            term: "Quiet hours",
            desc: "Define hours during which the daemon keeps initiative to itself.",
          },
          {
            term: "Observers",
            desc: "Add disk-watch or command-probe observers the pulse evaluates each beat; runtime-added ones can be removed here.",
          },
          {
            term: "Digest flush",
            desc: "Force-deliver the pending digest instead of waiting for its schedule.",
          },
        ],
      },
    ],
    tips: [
      "This feed is curated — for the raw firehose of every event, use Live Stream instead.",
    ],
    related: [
      { id: "schedules", label: "Schedules" },
      { id: "standing", label: "Standing" },
      { id: "feed", label: "Live Stream" },
    ],
  },

  health: {
    title: "Health",
    intro:
      "The daemon's own checks: is a model provider set up, is the disk filling, do schedules and messages get through. What needs you comes first. `agt doctor` in a terminal shows the same list, and also verifies the whole journal.",
    sections: [
      {
        heading: "Reading a row",
        items: [
          { term: "The dot", desc: "Red: it stops work, or soon will. Yellow: worth a look." },
          { term: "The second line", desc: "What to do about it. Commands are for a terminal." },
          { term: "The link", desc: "Where to act on it in this console." },
          { term: "Last 24 hours", desc: "Checks of past events look back one day, so an old problem does not warn for ever." },
          { term: "Could not be checked", desc: "The check failed or took too long. It says nothing about the thing itself." },
        ],
      },
    ],
    tips: ["`agt doctor --repair` pauses schedules that fire too often or cannot run."],
    related: [
      { id: "alerts", label: "Alerts" },
      { id: "mission", label: "Home" },
    ],
  },

  alerts: {
    title: "Alerts",
    intro:
      "What went wrong in the last seven days, the latest first: failed runs, a budget that is used up or nearly so, providers and channels that stopped working, blocked connections, halts. The bell in the header counts what you have not looked at yet; opening this page clears it.",
    sections: [
      {
        heading: "Reading a row",
        items: [
          { term: "The dot", desc: "Red is critical: work stopped. Yellow is a warning." },
          { term: "N times", desc: "The same problem repeated. The time is the latest one; hover the count for the first." },
          { term: "new", desc: "It happened, or happened again, since you last opened this page in this browser." },
          { term: "The link", desc: "Where to act on it: the run, the spending limit, the providers, the channels." },
        ],
      },
    ],
    tips: [
      "To get alerts on Telegram or another channel, turn on Alert Notifications in the Config Center.",
    ],
    related: [
      { id: "mission", label: "Home" },
      { id: "runs", label: "Runs" },
      { id: "configcenter", label: "Config Center" },
    ],
  },

  feed: {
    title: "Live Stream",
    intro:
      "The raw journal firehose: every event the daemon writes, streaming in live. The most truthful — and busiest — view in the console. The Timeline reads the same events as a story; this one keeps them raw.",
    sections: [
      {
        heading: "Taming the stream",
        items: [
          {
            term: "Pause / resume",
            desc: "Pause freezes the current snapshot so you can scroll and read without rows shifting under you; resume catches back up.",
          },
          {
            term: "Phase chips",
            desc: "Toggle whole phases of a run on and off — wake, plan, act, guard, outcome — each chip carrying the count over the WHOLE stream, so the numbers never move when you filter. The legacy console groups the same stream by event category instead.",
          },
          {
            term: "Search",
            desc: "Substring filter across event kind, subject, actor, correlation id and the event's summary — so a word that lives only in the payload is findable too.",
          },
          {
            term: "Correlation focus",
            desc: "Click the last-6 of any row's correlation id to filter the stream to that run only.",
          },
          {
            term: "Expand a row",
            desc: "Click to reveal sequence number, actor, subject and the full payload as an explorable JSON tree.",
          },
        ],
      },
    ],
    tips: [
      "Failure events get a red tint so failures are visible even at full scroll speed.",
      "Phase counts are computed over the unfiltered stream — toggling chips never changes the numbers.",
      "The browser keeps the last 300 events: this is a live window, not a history. Focus a run on the Timeline to read its full arc from the journal.",
    ],
    related: [
      { id: "mission", label: "Home" },
      { id: "timeline", label: "Timeline" },
      { id: "runs", label: "Runs" },
    ],
  },

  timeline: {
    title: "Timeline",
    intro:
      "What happened, in order. The same events as the Live Stream, read as a story: grouped into runs, each run named after what it was for, and every event saying what it MEANS rather than only what it is called.",
    sections: [
      {
        heading: "Reading the story",
        items: [
          {
            term: "A run",
            desc: "A thread of events that share a correlation id — the run id. The header names the run after its intent, shows its status and the phases it went through.",
          },
          {
            term: "The phases",
            desc: "Wake (why the run started), Plan (what it decided to do), Act (what it actually did), Guard (what challenged it or asked for a human), Outcome (how it ended), Other (everything else, including the daemon's own life).",
          },
          {
            term: "Focus a run",
            desc: "Focusing a run reads that run's FULL history from the journal and folds the live events into it — the browser's buffer only holds the last 300 events, so a run from an hour ago is gone from it.",
          },
          {
            term: "Open a run",
            desc: "The header's open-run link leaves the Timeline for that run's own page at #runs/<correlation_id> — the address you can send to a colleague.",
          },
        ],
      },
      {
        heading: "The filters",
        items: [
          {
            term: "Phase chips",
            desc: "Toggle whole phases on and off. The counts are over the whole stream, so they never move when you filter.",
          },
          {
            term: "Search",
            desc: "Matches the kind, subject, actor, correlation id and the event's summary — so text that only lives in the payload is findable.",
          },
        ],
      },
    ],
    tips: [
      "An approval REQUEST is a guard (a human is in the loop right now) and an approval GRANT is an outcome (the decision landed) — the phase chips tell the two apart.",
      "A run interrupted by another run comes back as a second thread with the same header. That is the truth: it was interrupted.",
    ],
    related: [
      { id: "feed", label: "Live Stream" },
      { id: "runs", label: "Runs" },
      { id: "mission", label: "Home" },
    ],
  },

  runs: {
    title: "Runs",
    intro:
      "Every run the daemon has executed — in-flight and finished — as a table you can read: one row per run, and every run with an address of its own.",
    sections: [
      {
        heading: "Finding a run",
        items: [
          {
            term: "Outcome chips",
            desc: "All / Running / Completed / Failed, each carrying the count over the rows this browser has loaded.",
          },
          {
            term: "Search box",
            desc: "Client-side search over the intent, the status and the correlation id — the words a run is actually known by.",
          },
          {
            term: "Run rows",
            desc: "Status badge, the intent (or correlation id), the live phase while it runs, the duration and the start time.",
          },
        ],
      },
      {
        heading: "A run's own page",
        items: [
          {
            term: "Open a run",
            desc: "Click the intent to open the run's own page at #runs/<correlation_id> — a permanent address you can bookmark, copy or send to a colleague.",
          },
          {
            term: "The phases",
            desc: "The run's ordered story: what woke it, what it decided, what it called, what the policy said, and how it ended.",
          },
          {
            term: "Tool calls",
            desc: "Every governed call with the policy's verdict — allowed, denied or hard-denied — and the arguments and the result one click away.",
          },
          {
            term: "Steer a run",
            desc: "Pause, resume, step one more iteration or inject a directive while the run is still in flight. Cancelling asks twice.",
          },
          {
            term: "Rollback",
            desc: "The checkpoints the daemon took during the run. Applying one restores that state and cannot be undone, so it is confirmed and marked.",
          },
        ],
      },
      {
        heading: "Watching runs live",
        items: [
          {
            term: "Live phase",
            desc: "A running row shows the phase it is in right now, folded from the live event stream, with the tool in flight.",
          },
          {
            term: "Stop a run",
            desc: "Each running row has a stop button that cancels just that run without halting the daemon. The stop is confirmed — work already done is kept.",
          },
          {
            term: "Load more",
            desc: "The list pages through the daemon's history fifty rows at a time; loading more keeps what is already on screen.",
          },
        ],
      },
      {
        heading: "The legacy console",
        paragraphs: [
          "The old console shows the same runs as expandable rows: clicking a row opens the whole detail under it. The redesigned console replaces that with the table and the run's own page, so the list stays a list and a run can be linked to.",
        ],
      },
    ],
    tips: [
      "A run's address is its correlation id — the same id the daemon journals, the approvals carry and the Timeline groups by.",
      "The run's history is read from the journal, not from the browser's event buffer, so a run that finished an hour ago still reads in full.",
    ],
    related: [
      { id: "agents", label: "Agents" },
      { id: "overseer", label: "Overseer" },
      { id: "autonomy", label: "Autonomy" },
      { id: "timeline", label: "Timeline" },
    ],
  },

};
