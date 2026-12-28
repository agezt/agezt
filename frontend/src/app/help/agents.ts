// app/help/agents.ts — the Agents section of the in-app manual.
// Day 5b split (see scripts/dev/split-help-topics.py).
// Topics: agents, agent, roster, overseer, council, conductor, research, toolforge, mcp, acp, browser-sessions, sandbox, flow, replay, analyst, search
//
// Each file exports a Record<string, HelpTopic> with just the
// topics that fall under the Agents section. The aggregator in
// help.ts spreads all six into the single HELP record. Topics
// remain plain data so they stay testable and tree-shakeable;
// <HelpDrawer> owns all presentation.

import type { HelpTopic } from "./types";

export const Agents: Record<string, HelpTopic> = {
  agents: {
    title: "Agents",
    intro:
      "Everything that runs by itself, in one list: your agents, and the orders, schedules and workflows that work without you.",
    sections: [
      {
        heading: "The list",
        items: [
          { term: "Agents", desc: "The ones with a name and a face. Each works when you, a schedule, an event or another agent asks." },
          { term: "Standing orders", desc: "What to do every time something happens." },
          { term: "Schedules", desc: "What to do at a set time." },
          { term: "Workflows", desc: "Fixed steps, started by hand, at a time, by an event or by a web address." },
          { term: "Parts of the system", desc: "Pulse, Reaper and Overseer, which are always there." },
        ],
      },
      {
        heading: "A row",
        items: [
          { term: "What wakes it", desc: "Said in words under the name, with the next time when there is one." },
          { term: "Open it", desc: "A click shows what it is, what it may use and what wakes it. From there you can wake it, pause it or open its own page." },
          { term: "A word beside the name", desc: "Only when something is not as it should be: paused, retired, or in need of repair." },
        ],
      },
      {
        heading: "Finding one",
        items: [
          { term: "Search", desc: "Looks at names, models and what wakes each one." },
          { term: "Show", desc: "Narrows the list to one kind or one state, with how many there are." },
        ],
      },
    ],
    tips: [
      "An agent that nothing wakes is not broken. It waits until somebody asks.",
      "If a part of the list could not be read, the page says which one.",
    ],
    related: [
      { id: "roster", label: "Roster" },
      { id: "standing", label: "Standing" },
      { id: "schedules", label: "Schedules" },
      { id: "overseer", label: "Overseer" },
    ],
  },

  agent: {
    title: "Agent identity page",
    intro:
      "One agent on its own page: who it is, what it does now, when it wakes next, and everything you can change about it.",
    sections: [
      {
        heading: "At the top",
        items: [
          { term: "The face", desc: "It works, sleeps or worries as the agent does." },
          { term: "Wake now, Pause", desc: "Start it at once, or keep it from starting. The menu beside them has the rest." },
          { term: "At a glance", desc: "What it did, what it spent today, whether it is well, and its model, which you can change right there." },
        ],
      },
      {
        heading: "The tabs",
        items: [
          { term: "Overview", desc: "What wakes it, what it may spend and what others wait for." },
          { term: "Activity", desc: "What it did, its runs, and its live events." },
          { term: "Wiring", desc: "Its schedules, orders and messages, and which messages may wake it." },
          { term: "Mind", desc: "Who it is, its rules and tasks, and its own memory, skills and files." },
          { term: "Model", desc: "What it thinks with, and what happened when a model did not answer." },
          { term: "Diagnostics", desc: "Its health, how to repair it, what it was refused and what it may do." },
        ],
      },
      {
        heading: "Repair",
        items: [
          { term: "Call a doctor", desc: "Another agent looks at what went wrong and keeps to your policy." },
          { term: "Self-repair", desc: "The agent works on its own files. If it changes who it is, that applies at once and Undo takes it back." },
          { term: "Run rounds", desc: "Several repairs in a row, each knowing how the one before ended." },
        ],
      },
    ],
    tips: [
      "The address of this page can be kept or shared.",
      "Retire keeps everything and can be undone. Remove cannot.",
    ],
    related: [
      { id: "roster", label: "Roster" },
      { id: "agents", label: "Agents" },
    ],
  },

  roster: {
    title: "Roster",
    intro:
      "Your team: each agent with its face, what it is for and when it wakes next. Here you make, change, pause and retire them.",
    sections: [
      {
        heading: "The team",
        items: [
          { term: "Your agents", desc: "The ones you made. A click opens the page of an agent." },
          { term: "Built-in guardians", desc: "The ones that came with agezt and look after it." },
          { term: "Retired", desc: "They do not work any more, and you can bring them back." },
          { term: "A word on a card", desc: "Only when something is off, with a line that says what." },
        ],
      },
      {
        heading: "What you can do",
        items: [
          { term: "The menu on a card", desc: "Wake now, Pause, Edit, Repair, Retire, Remove." },
          { term: "Quiet guardians", desc: "Offered when the guardians say or do more than they need to. It lowers how often they write and speak." },
          { term: "New agent", desc: "A short name and a few words about who it is are enough. The short name cannot be changed later." },
          { term: "Retire or remove", desc: "Both first show what the agent is bound to. Retire keeps all of it; Remove asks what to delete with it." },
        ],
      },
    ],
    tips: [
      "Look for an agent you can change before you make a new one. Two that do the same split what they know.",
      "From the command line: `agt run --agent <slug>`.",
    ],
    related: [
      { id: "agents", label: "Agents" },
      { id: "standing", label: "Standing" },
    ],
  },

  overseer: {
    title: "Overseer",
    intro:
      "Everybody at once: who asks for help, who works, what just happened, and a switch for each agent.",
    sections: [
      {
        heading: "The parts",
        items: [
          { term: "Asking for help", desc: "What an agent wrote on the board and nobody answered yet." },
          { term: "Working now", desc: "Each run that goes on, with who does it and what it uses." },
          { term: "Just now", desc: "The last ten things that matter: runs that began or ended, helpers, repairs, messages." },
          { term: "Everybody", desc: "A switch pauses or resumes an agent. The menu retires it." },
        ],
      },
    ],
    tips: [
      "The page keeps itself up to date. It says Offline when the live connection is down.",
    ],
    related: [
      { id: "agents", label: "Agents" },
      { id: "runs", label: "Runs" },
    ],
  },

  council: {
    title: "Council",
    intro:
      "Several models answer one hard question, read each other's answers, and give you one verdict. Use it where a single opinion is not enough.",
    sections: [
      {
        heading: "Asking",
        items: [
          { term: "The question", desc: "Write what is hard to decide and press Ask the council. You can leave the page; they go on, and it is here when you come back." },
          { term: "Rounds", desc: "First each one says what it thinks. In every round after that, 1 to 5, they answer each other." },
          { term: "Edit seats", desc: "Each seat is a name and a model. Two different models are the least that can disagree." },
        ],
      },
      {
        heading: "Reading the answer",
        items: [
          { term: "The verdict", desc: "What they settled on comes first. Who saw it differently is written under it." },
          { term: "The rounds", desc: "What each seat said, round by round, and who could not answer." },
          { term: "Asked before", desc: "Older questions open again as they were." },
        ],
      },
    ],
    tips: [
      "A model can sit here only if its provider has a key.",
      "Every seat is a real model call in every round, so more seats and rounds cost more.",
    ],
    related: [
      { id: "models", label: "Models" },
    ],
  },

  mcp: {
    title: "MCP Servers",
    intro:
      "Programs and services that give your agents more tools, for example for GitHub, a database or a browser.",
    sections: [
      {
        heading: "Your servers",
        items: [
          { term: "Turn on, Turn off", desc: "Counts at once. Turning on starts a program on this computer or connects to an address; the question says which." },
          { term: "Settings", desc: "What it runs, which keys it was given, and whether it turns on when AGEZT starts." },
        ],
      },
      {
        heading: "Adding one",
        items: [
          { term: "A known server", desc: "The form is filled in. Add only what it needs, such as a key or a folder." },
          { term: "Add your own", desc: "A command that starts a program, or the address of a service." },
          { term: "Only these tools", desc: "Gives your agents a part of what the server can do." },
          { term: "Offer all its tools as one", desc: "For a server with very many tools. It keeps the list an agent reads short." },
        ],
      },
    ],
    tips: [
      "A program sees only the keys you gave it, not the others.",
    ],
    related: [
      { id: "policy", label: "Policy" },
      { id: "connections", label: "Connections" },
    ],
  },

  "browser-sessions": {
    title: "Browser Sessions",
    intro:
      "When a site wants a sign-in, the agent asks you and opens a browser window on the computer that runs AGEZT. You sign in and close it, and the agent goes on in that session. It never sees your password.",
    sections: [
      {
        heading: "The list",
        items: [
          { term: "A session", desc: "Holds the sign-ins of one browser. Every agent that may use the browser can use it, as you." },
          { term: "You opened a site to sign in", desc: "AGEZT opened a window for it. Whether you signed in, only the site knows." },
          { term: "Pages kept", desc: "Sites whose page an agent kept to come back to." },
        ],
      },
      {
        heading: "Signing in",
        items: [
          { term: "Sign in to a site", desc: "Opens a window on the computer that runs AGEZT, before an agent needs it, for example for a job at night. An agent that opens the site later is told that you signed in and in which session." },
          { term: "Sign in again", desc: "For when a site has signed you out. The session stays the same." },
        ],
      },
      {
        heading: "Ending one",
        items: [
          { term: "End", desc: "Deletes the session with its cookies on this computer. To be sure at the site too, sign out of all devices in your account there." },
          { term: "Open now", desc: "A browser has it open. It can be ended once that is closed." },
        ],
      },
    ],
    related: [
      { id: "policy", label: "Policy" },
      { id: "configcenter", label: "Config Center" },
    ],
  },

  acp: {
    title: "ACP Agents",
    intro:
      "Coding programs on this computer that your agents can hand work to, such as Gemini CLI, Claude Code or Codex. ACP is the language they share.",
    sections: [
      {
        heading: "The list",
        items: [
          { term: "Installed", desc: "Found on this computer, with the command that starts it. The default one comes first." },
          { term: "Not installed", desc: "Copy the command, run it in a terminal, then press Refresh." },
        ],
      },
      {
        heading: "Using one",
        items: [
          { term: "Ask an agent", desc: "Tell it to give the work to one of them by name. The same rules and the same budget count for it." },
          { term: "The default", desc: "Is used when no name is given. It is set in the environment of AGEZT, as AGEZT_ACP_AGENT_CMD." },
        ],
      },
    ],
    related: [
      { id: "mcp", label: "MCP Servers" },
      { id: "agents", label: "Agents" },
    ],
  },

  sandbox: {
    title: "Sandbox",
    intro:
      "What your agents built by running code, and what those programs did.",
    sections: [
      {
        heading: "Projects",
        items: [
          { term: "A project", desc: "A folder of files an agent wrote. The line under its name counts them; what tools left behind is counted apart." },
          { term: "Its files", desc: "A click shows the text, up to the first 256 KiB. The button beside it downloads the file." },
          { term: "Delete project", desc: "Deletes the folder for good, after it asked you." },
        ],
      },
      {
        heading: "What they did",
        items: [
          { term: "Programs that ran", desc: "Who ran what, with a word only when it failed." },
          { term: "Connections that were stopped", desc: "Where a program wanted to go and was not let through." },
        ],
      },
    ],
    tips: [
      "Ask for \"a script that…\" in Chat, and the project shows up here.",
    ],
    related: [
      { id: "artifacts", label: "Artifacts & Files" },
    ],
  },

  // The `replay` topic used to live here and has been folded into the `runs`
  // topic in monitor.ts: Replay was never a separate screen, it was this same
  // component with a different tab label, so its guidance described what the
  // Runs page already does.
};
