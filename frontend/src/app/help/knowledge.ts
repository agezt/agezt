// app/help/knowledge.ts — the Knowledge section of the in-app manual.
// Day 5b split (see scripts/dev/split-help-topics.py).
// Topics: memory, world, skills, reflect
//
// Each file exports a Record<string, HelpTopic> with just the
// topics that fall under the Knowledge section. The aggregator in
// help.ts spreads all six into the single HELP record. Topics
// remain plain data so they stay testable and tree-shakeable;
// <HelpDrawer> owns all presentation.

import type { HelpTopic } from "./types";

export const Knowledge: Record<string, HelpTopic> = {
  memory: {
    title: "Memory",
    intro:
      "What your agents remember about you and your work. They write these notes as they go; you can add your own, change them, or make them forget.",
    sections: [
      {
        heading: "Reading",
        items: [
          {
            term: "Notes",
            desc: "The text of the note comes first. Below it: whose note it is, how sure the agent is, and when it was written.",
          },
          {
            term: "Search",
            desc: "Looks in the title, the text and the tags of the notes that are loaded. Load more to search further back.",
          },
          {
            term: "What they know about you",
            desc: "A short profile, written from the notes. You can have it written again at any time.",
          },
        ],
      },
      {
        heading: "Changing",
        items: [
          {
            term: "Teach something",
            desc: "Add a note yourself: what they should know, and what kind of note it is.",
          },
          {
            term: "Change",
            desc: "The changed note takes the place of the old one. The old one is kept in the history.",
          },
          {
            term: "Forget",
            desc: "No agent uses the note any more. It asks first. Delete forgotten notes later removes for good the ones forgotten more than 30 days ago, and says how many before it does.",
          },
          {
            term: "Share with every agent",
            desc: "A note belongs to the agent that wrote it until you share it. Then all of them can use it.",
          },
          {
            term: "Import and export",
            desc: "Under More actions. Importing the same file twice adds nothing the second time.",
          },
        ],
      },
    ],
    tips: [
      "When a conversation teaches an agent something, Chat says so, and the note appears here.",
    ],
    related: [
      { id: "world", label: "World" },
      { id: "data", label: "Data" },
    ],
  },

  world: {
    title: "World",
    intro:
      "The people, places and things your agents know about, and how they connect. The agents add to it as they work.",
    sections: [
      {
        heading: "Looking around",
        items: [
          {
            term: "The picture",
            desc: "Shows how they connect. When there are too many to read, it shows the best connected ones and says so.",
          },
          {
            term: "People and things",
            desc: "Everything they know, with its kind and other names. Search looks at names, kinds and other names.",
          },
          {
            term: "How they connect",
            desc: "One line for each connection, such as “Ada owns the blue car”.",
          },
        ],
      },
      {
        heading: "Changing",
        items: [
          {
            term: "Add",
            desc: "Give a name and a kind.",
          },
          {
            term: "Change",
            desc: "Edit other names and facts. A fact is a pair, such as “birthday” and “4 May”.",
          },
          {
            term: "Connect two",
            desc: "Choose the two, and say how one is related to the other.",
          },
          {
            term: "Forget",
            desc: "In the menu beside each person, thing or connection. It asks first.",
          },
          {
            term: "Import and export",
            desc: "Under More actions. Importing the same file twice adds nothing the second time.",
          },
        ],
      },
    ],
    tips: [
      "What has not come up for a long time slowly loses weight, so the picture keeps to what matters now.",
    ],
    related: [
      { id: "memory", label: "Memory" },
    ],
  },

  skills: {
    title: "Skills",
    intro:
      "What your agents learned to do. A new skill is tested first, and it is used once you approve it.",
    sections: [
      {
        heading: "Waiting for your yes",
        items: [
          { term: "Approve", desc: "A draft goes into testing; a tested one goes into use." },
          { term: "Reject", desc: "It is put away, and its history is kept." },
          { term: "Being tested", desc: "The skill is tried beside real work, without being used. The line says how often it did well." },
        ],
      },
      {
        heading: "The list",
        items: [
          { term: "A word beside the name", desc: "Only when a skill is not in use, or when its text looks risky." },
          { term: "Open it", desc: "Its steps, what looks risky, what changed since the version before, and what it is used for." },
          { term: "Only for one agent", desc: "What an agent learned for itself is used by that agent alone, until you share it." },
          { term: "Not used lately", desc: "Skills that only take up room. Retire them with one button." },
        ],
      },
      {
        heading: "Your own",
        items: [
          { term: "New skill", desc: "Write the steps yourself. It is tested like any other." },
          { term: "Revise", desc: "Makes a new version. The one in use stays until you approve the new one." },
        ],
      },
    ],
    tips: [
      "Search for the name of an agent to see what it taught itself.",
    ],
    related: [
      { id: "roster", label: "Roster" },
    ],
  },

  research: {
    title: "Research",
    intro:
      "Ask something that takes reading. The question is split into smaller ones, pages are read, and you get one answer with its sources. It is not a conversation: every question starts afresh.",
    sections: [
      {
        heading: "Asking",
        items: [
          {
            term: "Question",
            desc: "Write it as you would ask a person. One clear question gives a better answer than three at once.",
          },
          {
            term: "Options",
            desc: "How many smaller questions to ask, how many sources to read, and whether to check statements against the sources. Checking takes longer.",
          },
        ],
      },
      {
        heading: "The answer",
        items: [
          {
            term: "Sources",
            desc: "The numbers in the answer lead to the pages it came from.",
          },
          {
            term: "Checked statements",
            desc: "Shows for each one whether the sources support it, speak against it, or do not settle it.",
          },
          {
            term: "How it got there",
            desc: "The smaller questions, each with what was found for it.",
          },
        ],
      },
    ],
    tips: [
      "Asked before lists your last questions on this browser. Choose one to ask it again.",
    ],
    related: [
      { id: "analyst", label: "Analyst" },
      { id: "reflect", label: "Reflect" },
    ],
  },

  analyst: {
    title: "Analyst",
    intro:
      "Everything that happened here, newest first: work that started and ended, tools that were used, decisions, and problems. It is read from the journal, which nobody can change afterwards.",
    sections: [
      {
        heading: "Finding something",
        items: [
          {
            term: "Search the journal",
            desc: "Looks in the kind, the author, the subject, the run ID and the text of the entries that were read.",
          },
          {
            term: "Kinds",
            desc: "Shows one kind of event only. The list holds the kinds that really occur.",
          },
          {
            term: "Entries to read",
            desc: "How far back to go. More entries take longer.",
          },
        ],
      },
      {
        heading: "Reading it",
        items: [
          {
            term: "An entry",
            desc: "A sentence, who did it, and when. Open it for the run ID and the full record.",
          },
          {
            term: "What happens most",
            desc: "Many problems of one kind in a short time are worth a look.",
          },
          {
            term: "Who does most",
            desc: "The agents and parts of agezt that write the most entries.",
          },
        ],
      },
    ],
    tips: [
      "To follow one piece of work, copy its run ID from an entry and search for it.",
    ],
    related: [
      { id: "research", label: "Research" },
      { id: "reflect", label: "Reflect" },
    ],
  },

  reflect: {
    title: "Reflect",
    intro:
      "What your agents have learned, and where they corrected themselves. It is put together from their notes and the journal.",
    sections: [
      {
        heading: "What you see",
        items: [
          {
            term: "Lessons",
            desc: "Notes in which an agent wrote down something it learned.",
          },
          {
            term: "Corrections",
            desc: "Notes about a mistake or something that was put right.",
          },
          {
            term: "Changed its mind",
            desc: "Notes that took the place of an older one, with what the old one said when it is known.",
          },
          {
            term: "What comes up most",
            desc: "The subjects that are written about most.",
          },
          {
            term: "Decisions and changes",
            desc: "The journal entries behind it: notes that were written or replaced, decisions, approvals and failed work.",
          },
        ],
      },
    ],
    tips: [
      "Notes are sorted by the words in them, so now and then one lands under the wrong heading.",
    ],
    related: [
      { id: "research", label: "Research" },
      { id: "analyst", label: "Analyst" },
      { id: "memory", label: "Memory" },
    ],
  },
};
