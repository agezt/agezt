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
      "What happened without anybody asking for it: schedules and standing orders that ran, skills that were learned, repairs, messages to you. Beside it is the heartbeat, with how often it looks around and how much it tells you.",
    sections: [
      {
        heading: "What it did",
        items: [
          { term: "The chips", desc: "Show one kind only, such as Schedules or Repairs. The number says how many there are." },
          { term: "5 times", desc: "The same thing happened several times in a row. It takes one line." },
          { term: "Open the run, Open the repair", desc: "The whole story of that one." },
          { term: "How the repairs went", desc: "Which agent was repaired, who helped and how it ended." },
        ],
      },
      {
        heading: "The heartbeat",
        items: [
          { term: "Look now", desc: "It looks around once, at once. This works while it is paused too." },
          { term: "Pause", desc: "It no longer looks around by itself. Schedules still run." },
          { term: "What it tells you", desc: "Only alerts, what matters, or everything it notices." },
          { term: "How often", desc: "How much time lies between two looks. After a restart of the daemon the default is back." },
          { term: "Quiet hours", desc: "Hours in which only alerts reach you." },
          { term: "What it watches", desc: "Add a disk that may fill up, or a command that should keep working. What you added you can also remove." },
          { term: "Send held messages", desc: "Messages that were collected for later are sent now." },
        ],
      },
    ],
    tips: ["Every single event is in the Live Stream."],
    related: [
      { id: "schedules", label: "Schedules" },
      { id: "standing", label: "Standing orders" },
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
      "Every event of the daemon as it is written, the latest first. The Timeline tells the same as stories; this page leaves nothing out.",
    sections: [
      {
        heading: "Finding something",
        items: [
          { term: "Pause", desc: "The list holds still while you read. Press Resume to see what came since." },
          { term: "The chips", desc: "Show or hide a kind of event: Start, Plan, Work, Checks, Result and Other. The numbers count everything, also what is hidden." },
          { term: "Search", desc: "Looks in the name of the event, its text, the agent and the run." },
          { term: "Show only run", desc: "Open an event and press this to see nothing but its run." },
          { term: "An event", desc: "Press it for its number, its subject and everything it holds." },
        ],
      },
    ],
    tips: ["Your browser keeps the last 300 events. What is older is in the Timeline and on the page of each run."],
    related: [
      { id: "mission", label: "Home" },
      { id: "timeline", label: "Timeline" },
      { id: "runs", label: "Runs" },
    ],
  },

  timeline: {
    title: "Timeline",
    intro: "What happened, told as stories: one for each run, the latest first, with who did it and how it ended.",
    sections: [
      {
        heading: "Reading a story",
        items: [
          { term: "The title", desc: "What the run was for. It opens the page of the run." },
          { term: "The steps", desc: "What woke it, what it decided, what it did, what was checked and how it ended." },
          { term: "Read the whole story", desc: "Reads every step of that one run, however old it is." },
        ],
      },
      {
        heading: "Finding something",
        items: [
          { term: "The chips", desc: "Show or hide a kind of step. The numbers count everything, also what is hidden." },
          { term: "Search", desc: "Looks in the texts, the agents and the runs." },
        ],
      },
    ],
    tips: ["It starts with the last thousand events. Older runs are on the Runs page."],
    related: [
      { id: "feed", label: "Live Stream" },
      { id: "runs", label: "Runs" },
      { id: "mission", label: "Home" },
    ],
  },

  runs: {
    title: "Runs",
    intro: "Every piece of work, the latest first: what was asked, who did it, how long it took and whether it worked.",
    sections: [
      {
        heading: "The list",
        items: [
          { term: "The chips", desc: "All, Running, Done or Failed. The numbers count what is loaded here." },
          { term: "Search", desc: "Looks in the request, the status and the ID of the run." },
          { term: "A running one", desc: "It says what it does at this moment. Stop ends only that run and asks first. What it has done stays." },
          { term: "Load more", desc: "Older runs, fifty at a time." },
        ],
      },
      {
        heading: "The page of a run",
        items: [
          { term: "The answer", desc: "What came out, or why it failed. It stands first." },
          { term: "How it went", desc: "The steps in order: what woke it, what it decided, what it did and what was checked." },
          { term: "Tool calls", desc: "Every tool it used, whether that was allowed, what went in and what came back." },
          { term: "Step in", desc: "While it runs: pause it, let it do one more round, tell it something, or stop it." },
          { term: "Undo what it changed", desc: "Copies that were made before a change. Bringing one back replaces what is there now, so it asks first." },
          { term: "Its address", desc: "Every run has one. You can bookmark it or send it to somebody." },
        ],
      },
    ],
    tips: ["The history comes from the daemon's journal, so an old run reads in full too."],
    related: [
      { id: "agents", label: "Agents" },
      { id: "autonomy", label: "Autonomy" },
      { id: "timeline", label: "Timeline" },
    ],
  },

};
