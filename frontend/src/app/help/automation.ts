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
      "A workflow is a fixed series of steps: use a tool, ask a model, choose a way, wait for your yes. It runs the same way every time.",
    sections: [
      {
        heading: "The list",
        items: [
          { term: "What starts it", desc: "The clock, something that happens, a web call, or only you." },
          { term: "Off", desc: "It does not start by itself. You can still run it from the canvas." },
          { term: "The menu", desc: "Open it on the canvas, turn it on or off, or remove it. Removing asks first." },
          { term: "Its address", desc: "Every workflow has one. You can bookmark it or send it to somebody." },
        ],
      },
      {
        heading: "The canvas",
        items: [
          { term: "Add a step", desc: "Choose one from the list beside the canvas, then draw a line from the step before it." },
          { term: "A step", desc: "Press it to set it up. Apply keeps the change on the canvas; Save keeps it for good." },
          { term: "What a step can read", desc: "{{fetch.output}} stands for what the step with the ID fetch gave back." },
          { term: "When it fails", desc: "How long a step may take and how often it is tried again." },
          { term: "Try this step alone", desc: "Runs one step with data you type, without the rest." },
          { term: "Describe it", desc: "Say in your own words what it should do and it is drawn for you. Nothing is saved until you save it." },
          { term: "Save and run", desc: "The canvas shows how far it is. Afterwards every step shows what went in and what came out." },
          { term: "Past runs", desc: "Choose one to see on the canvas how it went." },
        ],
      },
    ],
    tips: ["A workflow that starts by a web call needs a secret. The step that starts it says where to send the call."],
    related: [
      { id: "schedules", label: "Schedules" },
      { id: "standing", label: "Standing orders" },
    ],
  },

  schedules: {
    title: "Schedules",
    intro: "What gets done by itself, and when. The next one stands first, the paused ones last.",
    sections: [
      {
        heading: "The list",
        items: [
          { term: "The face", desc: "The agent that does it. A sign in its place means that no agent is needed: a workflow, a tool or upkeep." },
          { term: "Needs attention", desc: "It cannot run, or it runs more often than is good. The row says which. You can pause all of them at once." },
          { term: "Run now", desc: "Does it once at once. The plan stays the same." },
          { term: "The menu", desc: "Edit, pause or resume, details, remove. Removing asks first." },
          { term: "Done lately", desc: "What ran, when and whether it worked. The title opens the run." },
        ],
      },
      {
        heading: "Planning something",
        items: [
          { term: "What runs", desc: "A task for an agent, a workflow, upkeep of the daemon, or one tool." },
          { term: "When", desc: "Every so many minutes or hours, again after it has finished, between two hours of the day, every day at a time, or once." },
          { term: "Changing one", desc: "When it runs changes only if you change it. A new name moves nothing." },
        ],
      },
    ],
    tips: ["An agent can plan work for itself too. The details of a row say who made it."],
    related: [
      { id: "standing", label: "Standing orders" },
      { id: "autonomy", label: "Autonomy" },
      { id: "workflows", label: "Workflows" },
    ],
  },

  standing: {
    title: "Standing orders",
    intro: "An order says: when this happens, do that. A time can wake it, or something that happens, such as a failed run or a message.",
    sections: [
      {
        heading: "The list",
        items: [
          { term: "What it may do", desc: "Only report; ask before it changes anything; or act by itself and ask when it is unsure." },
          { term: "The agent", desc: "The order is done with the character, the model, the memory and the budget of this agent." },
          { term: "Needs attention", desc: "It cannot run, or it runs too often. The row says which." },
          { term: "History and details", desc: "What happened with the order so far, and its technical settings." },
        ],
      },
      {
        heading: "Making and changing one",
        items: [
          { term: "What wakes it", desc: "A time or an event. This cannot be changed later: remove the order and make a new one." },
          { term: "Extra tries", desc: "The result is checked, and what is missing is tried again this many times." },
          { term: "Pause between two events", desc: "Events that come sooner do not wake it again." },
          { term: "Import or export", desc: "All orders as a file. An import adds every order of the file, so the same file twice leaves two of each." },
        ],
      },
    ],
    tips: ["A schedule is for work at a time. A standing order can also react to what happens."],
    related: [
      { id: "schedules", label: "Schedules" },
      { id: "agents", label: "Agents" },
      { id: "autonomy", label: "Autonomy" },
    ],
  },

};
