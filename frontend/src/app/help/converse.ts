// app/help/converse.ts — the Converse section of the in-app manual.
// Day 5b split (see scripts/dev/split-help-topics.py).
// Topics: jarvis, chat, voice, inbox, artifacts, data, board, approvals
//
// Each file exports a Record<string, HelpTopic> with just the
// topics that fall under the Converse section. The aggregator in
// help.ts spreads all six into the single HELP record. Topics
// remain plain data so they stay testable and tree-shakeable;
// <HelpDrawer> owns all presentation.

import type { HelpTopic } from "./types";

export const Converse: Record<string, HelpTopic> = {

  voice: {
    title: "Voice",
    intro:
      "Talk instead of writing. It listens until you pause, does the work, and says the answer aloud. Talk over it at any time, and it stops and listens.",
    sections: [
      {
        heading: "In a conversation",
        items: [
          { term: "The face", desc: "It shows what goes on: it looks at you while it listens, looks about while it thinks, and grows with your voice, so you see that it hears you." },
          { term: "Your turn", desc: "Just speak. A short pause ends your turn; there is nothing to hold down." },
          { term: "Interrupting", desc: "Start to talk while it speaks, and it stops at once." },
          { term: "What was said", desc: "Both sides are written under the face as you go." },
        ],
      },
      {
        heading: "Choices",
        items: [
          { term: "Who answers", desc: "The console's own assistant, or one of your agents. It cannot be changed while you talk." },
          { term: "Wait for its name", desc: "Each turn starts only when you say \"agezt\" or \"jarvis\". Off, it starts as soon as you speak." },
          { term: "Voice setup", desc: "Hearing turns your speech into text, Voice says the answers. A change takes effect after a restart." },
        ],
      },
    ],
    tips: [
      "To be heard you need a hearing provider. Without a voice provider, answers use the browser's own voice.",
      "What you say is handled like a written message: the same tools, rules and memory.",
    ],
    related: [
      { id: "agents", label: "Agents" },
      { id: "connections", label: "Connections" },
    ],
  },

  jarvis: {
    title: "Jarvis",
    intro: "Your assistant at a glance: what it is doing, who can help, and a few things to ask with one press.",
    sections: [
      {
        heading: "On this page",
        items: [
          { term: "Ask me to", desc: "Each line starts a new chat with that request and takes you there. While an answer is being written, it waits in line." },
          { term: "Lately", desc: "The last five runs, with who did them. Press one to read what happened." },
          { term: "Who can help", desc: "Your agents. One that sleeps is paused. Press one to open it." },
          { term: "Voice needs setup", desc: "Shown until the assistant can both hear and speak." },
        ],
      },
    ],
    tips: ["The runs refresh every ten seconds and the agents every thirty."],
    related: [
      { id: "chat", label: "Chat" },
      { id: "runs", label: "Runs" },
      { id: "roster", label: "Roster" },
    ],
  },

  chat: {
    title: "Chat",
    intro:
      "Ask for something and watch it being done. The chat you can open beside any page is this same conversation.",
    sections: [
      {
        heading: "Conversations",
        items: [
          { term: "The list", desc: "Pinned ones first, then by when they were last used. The three dots on a row pin, rename or delete it. On a phone the list is behind the button at the top left." },
          { term: "From your channels", desc: "What people wrote to your agents on Telegram, Slack and the like. Open one to follow it and answer there." },
        ],
      },
      {
        heading: "The answer",
        items: [
          { term: "Used, wanted to use", desc: "One line for each tool. Press it to see what went in and what came back. A badge shows only when it failed or was not allowed." },
          { term: "Continue, Start over", desc: "After a failure: go on from where it stopped, or from the beginning." },
          { term: "Your own message", desc: "The pencil changes it and asks again from there. What came after it is replaced." },
        ],
      },
      {
        heading: "The box",
        items: [
          { term: "Who, which model, where", desc: "The agent that answers, the model it uses, and where commands run. Each conversation keeps its own." },
          { term: "Identity", desc: "Tell it who to be in this conversation only." },
          { term: "Pictures", desc: "Choose, paste or drop up to three with a message. A reload keeps the words of a conversation, not its pictures." },
          { term: "Attach", desc: "Hand it a skill, a memory or an older run to read first." },
          { term: "Enter", desc: "Sends; Shift+Enter starts a new line. While it works, your next message waits and is sent when it is done." },
        ],
      },
    ],
    tips: [
      "Conversations are kept in this browser. The runs they start are kept by the daemon.",
      "In a long conversation the older half is carried as a summary, which you can open and read.",
    ],
    related: [
      { id: "jarvis", label: "Jarvis" },
      { id: "runs", label: "Runs" },
      { id: "council", label: "Council" },
    ],
  },

  artifacts: {
    title: "Artifacts & Files",
    intro:
      "Everything your agents made: reports, pictures, pages, code and data, newest first. The workspace, the folder they work in, is one press away.",
    sections: [
      {
        heading: "Made for you",
        items: [
          {
            term: "Kinds",
            desc: "The chips show how many files there are of each kind. Choose one to see only those.",
          },
          {
            term: "Search",
            desc: "Looks at the name, the caption, where a file came from and who sent it.",
          },
          {
            term: "What runs kept for themselves",
            desc: "Long results of tools are stored too. They are hidden so they do not bury the rest; the button under the files shows them.",
          },
          {
            term: "Delete old files",
            desc: "Under More actions. It counts the files older than 30 days first and asks before it deletes them. The newest files are always kept.",
          },
        ],
      },
      {
        heading: "Looking at a file",
        items: [
          {
            term: "Preview",
            desc: "Pictures, web pages, documents, code, data and PDF open in place. Web pages are shown without running their scripts. Text over 2 MB is not shown; download it.",
          },
          {
            term: "Download and delete",
            desc: "At the top of the preview. Deleting asks first.",
          },
          {
            term: "Show in workspace",
            desc: "Appears when the file still lies in the folder where the agent wrote it.",
          },
        ],
      },
      {
        heading: "Workspace",
        items: [
          {
            term: "Folders and files",
            desc: "Open a folder to go into it, and use the path above the list to go back. Choose a file to read or download it.",
          },
        ],
      },
    ],
    related: [
      { id: "data", label: "Data" },
    ],
  },

  data: {
    title: "Data",
    intro:
      "The lists your agents keep for you, such as expenses, contacts and tasks. You can read, search and change everything in them.",
    sections: [
      {
        heading: "Lists",
        items: [
          {
            term: "The shelf",
            desc: "All lists with how many records each holds. Some come with agezt; your agents make others when they need them.",
          },
          {
            term: "Views",
            desc: "Expenses, calendar, tasks, habits, notes, bookmarks and contacts each have a view of their own. Any other list is a table.",
          },
        ],
      },
      {
        heading: "Records",
        items: [
          {
            term: "Add, change, delete",
            desc: "Use Add for a new record and the buttons beside each one to change or delete it. Deleting asks first.",
          },
          {
            term: "Search",
            desc: "Looks through every record of the open list.",
          },
          {
            term: "From",
            desc: "When several agents write to a list, choose one to see only what came from it.",
          },
        ],
      },
    ],
    tips: [
      "Ask an agent in Chat to keep track of something, and the list appears here.",
    ],
    related: [
      { id: "artifacts", label: "Artifacts & Files" },
      { id: "memory", label: "Memory" },
    ],
  },
};
