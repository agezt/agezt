// app/help/automation.ts — the Automation section of the in-app manual.
// Day 5b split (see scripts/dev/split-help-topics.py).
// Topics: workflows, schedules, standing
//
// Each file exports a Record<string, HelpTopic> with just the
// topics that fall under the Automation section. The aggregator in
// help.ts spreads all six into the single HELP record. Topics
// remain plain data so they stay testable and tree-shakeable;
// <HelpDrawer> owns all presentation.

import type { HelpTopic } from "./types";

export const Automation: Record<string, HelpTopic> = {
  workflows: {
    title: "Workflows",
    intro:
      "The typed-node DAG editor: build automations from triggers (manual, cron, event, webhook), tool steps, LLM steps, branches, loops, and approval gates — every run journaled.",
    sections: [
      {
        heading: "The list",
        items: [
          {
            term: "The table",
            desc: "One row per workflow in the V2 console: whether it is armed, what it is called, what starts it, how big it is, and whether it worked last. The legacy console lists the same workflows as cards.",
          },
          {
            term: "The counts",
            desc: "The filter chips count the whole list — All, and one per way a workflow starts (draft, scheduled, reactive, on demand) — so you see what is where before you open a bucket.",
          },
          {
            term: "A workflow has an address",
            desc: "#workflows/<name> opens that workflow's canvas, and #workflows/_new asks for the create flow. The graph you were editing yesterday has a URL: it can be bookmarked, shared and linked, and both consoles open the same graph from it.",
          },
          {
            term: "The actions",
            desc: "Open takes you to the canvas; enable and disarm the trigger; remove deletes the graph and asks first. Running a workflow lives on the canvas, not on the row.",
          },
        ],
      },
      {
        heading: "The canvas",
        items: [
          {
            term: "Node palette & config",
            desc: "Drag nodes from the left palette; configure the selected node in the right panel, wiring data between nodes via handles.",
          },
          {
            term: "What a node card says",
            desc: "Three things: what KIND of node it is, what you NAMED it, and what it is configured to do (\"cron every 30s\"). The card wears a tone - good, accent, info or warn - instead of a colour of its own, so a theme can change it and a contrast gate can measure it.",
          },
          {
            term: "One canvas, two consoles",
            desc: "The canvas is the same component in both consoles, and the address is what carries you to it: #workflows is the list, #workflows/<name> is that graph, #workflows/_new is the create flow. A bookmark opens the same graph wherever you are.",
          },
          {
            term: "Real controls, not styled divs",
            desc: "The panels around the canvas are the same in both consoles: a field with a fixed set of choices is a listbox you can type into, a boolean is a switch, and the copilot and the create flow are real dialogs - Escape closes them, the focus stays inside them, and a screen reader announces them.",
          },
          {
            term: "The name rule answers beside the field",
            desc: "Type a name the daemon would refuse and the create form says why right there, next to the name field, instead of the answer arriving in a corner.",
          },
          {
            term: "Reliability per node",
            desc: "Timeout, retry count, and retry delay are set per node — production workflows fail predictably, not silently.",
          },
          {
            term: "Node inspection",
            desc: "After a run, the node panel shows that node's actual input, output, and attempt count.",
          },
          {
            term: "Dry-run a node",
            desc: "Test a single node with mock upstream data before committing the whole workflow.",
          },
          {
            term: "Copilot",
            desc: "Describe the workflow (or a change) in natural language; the copilot drafts it onto the canvas. Drafts are never auto-saved — you review, then Save.",
          },
          {
            term: "Save & Run",
            desc: "Runs are asynchronous; nodes recolor live on the canvas as the run progresses. The Runs drawer lists past runs and can replay one onto the canvas.",
          },
        ],
      },
    ],
    tips: [
      "Webhook-triggered workflows give external systems a URL to fire — check the trigger config for the endpoint.",
    ],
    related: [
      { id: "schedules", label: "Schedules" },
      { id: "standing", label: "Standing" },
    ],
  },

  schedules: {
    title: "Schedules",
    intro:
      "Every typed cron job — agent wake, workflow run, daemon task, or tool call — with live countdowns, pause/resume, run-now, and full fire history.",
    sections: [
      {
        heading: "Reading the cockpit",
        items: [
          {
            term: "The summary",
            desc: "Total, enabled and paused counts sit under the title; the due-within-the-hour count rides the countdown.",
          },
          {
            term: "The table",
            desc: "One row per schedule: whether it is active, what it does, how often it fires, which target it runs, when it fires next, and how the last firing went.",
          },
          {
            term: "The counts",
            desc: "The filter chips count the whole list — All, Attention, and one per kind of target — so you see what is where before you open a bucket.",
          },
          {
            term: "Attention",
            desc: "A schedule needs attention when its target is missing or blocked, or when its cadence is noisier than the daemon recommends. The row says which.",
          },
          {
            term: "The source",
            desc: "Agent-created schedules wear a distinct accent badge — worth reviewing periodically, since the daemon can arm future cron jobs for itself.",
          },
          {
            term: "Fire history",
            desc: "The recent firings the daemon has recorded, with the executor, the effect class and the duration of each.",
          },
          {
            term: "Fire preview",
            desc: "The legacy console previews the next five fire times for any schedule; the V2 table shows the next fire and its countdown instead.",
          },
        ],
      },
      {
        heading: "Managing",
        items: [
          {
            term: "Controls",
            desc: "Run Now fires immediately; Pause stops the schedule and Resume starts it again; Remove deletes it, and asks first.",
          },
          {
            term: "Pause attention",
            desc: "One action pauses every enabled schedule that needs attention — after a confirmation, because it stops real work.",
          },
          {
            term: "New schedule",
            desc: "One form, in both consoles: pick the target (an agent wake, a workflow, a daemon system task or a typed tool call), the cadence (every N minutes or hours, a cycle, a window, a daily time, or a one-shot), and the optional payload. The form says what it will post, and refuses a managed sub-agent, a denied tool or a payload that does not parse before anything is saved.",
          },
          {
            term: "Editing",
            desc: "Edit changes the target and the label. The cadence is rewritten only when you touch the timing controls — renaming a job never reschedules it.",
          },
          {
            term: "Import / export",
            desc: "Schedules round-trip as JSON. Import is additive and dedupes by intent only — re-importing the same bundle can create near-duplicates if cadences differ. The legacy console carries the import/export buttons; the V2 table does not yet.",
          },
        ],
      },
    ],
    tips: [
      "A schedule whose target is missing keeps firing into a wall — the attention badge is the daemon telling you the job cannot land.",
    ],
    related: [
      { id: "standing", label: "Standing" },
      { id: "autonomy", label: "Autonomy" },
      { id: "workflows", label: "Workflows" },
    ],
  },

  standing: {
    title: "Standing",
    intro:
      "Standing orders: durable wake rules that fire on a cron schedule or event trigger, optionally running as a specific roster agent with a chosen autonomy mode.",
    sections: [
      {
        heading: "Order anatomy",
        items: [
          {
            term: "Triggers",
            desc: "Cron schedule and/or event subject — at least one is required. Both show as color-coded icons on the row.",
          },
          {
            term: "Autonomy mode",
            desc: "inform_only (report, don't act), ask (request approval), or act_or_ask (act within policy, escalate past it).",
          },
          {
            term: "Agent binding",
            desc: "An order can run AS a roster agent — that agent's soul, model, memory, and budget all apply to the firing.",
          },
          {
            term: "Assure",
            desc: "A retry count: how many times the daemon re-attempts an order whose outcome didn't verify.",
          },
        ],
      },
      {
        heading: "Managing",
        items: [
          {
            term: "Controls",
            desc: "Run Now, Pause/Resume, Edit (name, plan, agent, mode, assure), Remove.",
          },
          {
            term: "History",
            desc: "Toggle to see the order's recent firings from the journal, and the stored fields the daemon holds.",
          },
          {
            term: "Import / export",
            desc: "JSON round-trip; import is additive, keyed on name + trigger.",
          },
          {
            term: "The wake rule",
            desc: "An edit changes what the order DOES when it fires — the wake rule itself is not editable there. Remove the order and create a new one to change when it fires.",
          },
        ],
      },
    ],
    tips: [
      "Schedules run typed targets on a clock; standing orders are durable wake rules that can react to events and carry autonomy policy.",
    ],
    related: [
      { id: "schedules", label: "Schedules" },
      { id: "roster", label: "Roster" },
      { id: "autonomy", label: "Autonomy" },
    ],
  },

};
