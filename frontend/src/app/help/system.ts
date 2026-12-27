// app/help/system.ts — the System section of the in-app manual.
// Day 5b split (see scripts/dev/split-help-topics.py).
// Topics: overview, setup, toolbox, channels, market, persona, configcenter, connections, providers, models, routing, chains, tools, catalog, policy, cache, storage, backup, wizards, workboard, incident
//
// Each file exports a Record<string, HelpTopic> with just the
// topics that fall under the System section. The aggregator in
// help.ts spreads all six into the single HELP record. Topics
// remain plain data so they stay testable and tree-shakeable;
// <HelpDrawer> owns all presentation.

import type { HelpTopic } from "./types";

export const System: Record<string, HelpTopic> = {
  setup: {
    title: "Setup",
    intro:
      "The first questions, one at a time: a password for this console, an AI service, a model, and if you like a stand-in and Telegram.",
    sections: [
      {
        heading: "The questions",
        items: [
          { term: "Password", desc: "Whoever opens this console can give your agents orders. A new install starts with a password that anyone can guess, so change it." },
          { term: "AI service", desc: "What your agents think with. Paste its API key, or sign in with ChatGPT if you pay for a plan. A service that runs on this computer needs no key." },
          { term: "Model", desc: "The one your agents use when nothing else is chosen." },
          { term: "Stand-ins", desc: "Models that take over when the first does not answer. You can leave this out." },
          { term: "Telegram", desc: "Lets you write to your agents from your phone. You can leave this out too." },
        ],
      },
      {
        heading: "When it opens",
        items: [
          { term: "On a new install", desc: "It fills the screen until one AI service is ready or you skip it." },
          { term: "Later", desc: "Open it here any time. What you do not change stays as it is." },
        ],
      },
    ],
    related: [
      { id: "models", label: "Models & Keys" },
      { id: "channels", label: "Channels" },
    ],
  },

  channels: {
    title: "Channels",
    intro:
      "Where you talk to your agents, and where they write to you: Telegram, WhatsApp, Slack, email and about thirty others.",
    sections: [
      {
        heading: "Connected",
        items: [
          { term: "Manage", desc: "Opens the accounts of a channel. A channel can have several, and they all run at the same time." },
          { term: "Send a test", desc: "Sends a short message, so you see that it arrives." },
          { term: "Restart needed", desc: "It is set up and starts to work after AGEZT is started again." },
          { term: "Not connected", desc: "The service refused or did not answer. The reason stands below the name." },
        ],
      },
      {
        heading: "Connecting one",
        items: [
          { term: "The form", desc: "Shows where to get what it asks for. A key that was saved is never shown again." },
          { term: "Experimental", desc: "Few people use these, so a fault can go unnoticed. They work like the others; send a test after you set one up." },
          { term: "Who may write", desc: "Name the people or chats that may give orders. While the list is empty, nobody can." },
        ],
      },
      {
        heading: "Recent deliveries",
        items: [
          { term: "What was sent out", desc: "Look here when a message did not come: it says when it was sent and what the service answered." },
        ],
      },
    ],
    tips: [
      "Some channels only send. The line below the name says so.",
    ],
    related: [
      { id: "connections", label: "Connections" },
      { id: "configcenter", label: "Config Center" },
    ],
  },

  market: {
    title: "Marketplace",
    intro:
      "Packs of skills and tools other people made. Install one, and your agents can use it.",
    sections: [
      {
        heading: "The list",
        items: [
          { term: "A pack", desc: "What it does, and how many skills, MCP servers and command line tools it brings." },
          { term: "Open it", desc: "A click on its name shows the security review, everything inside and the readme, before you install." },
          { term: "Installed only", desc: "Shows what you already have. Update ready means a newer version waits." },
        ],
      },
      {
        heading: "Installing",
        items: [
          { term: "Install", desc: "Adds its skills and MCP servers. It never installs command line tools; it tells you which ones it needs." },
          { term: "Uninstall", desc: "Takes away what the pack added and nothing else." },
          { term: "Sources", desc: "Where packs come from. The built-in ones are always there; add the address of another marketplace here." },
        ],
      },
    ],
    tips: [
      "Add missing command line tools on the Toolbox page.",
    ],
    related: [
      { id: "skills", label: "Skills" },
      { id: "mcp", label: "MCP Servers" },
    ],
  },

  backup: {
    title: "Backups",
    intro:
      "What AGEZT kept before it changed a file, a setting, a skill or a workflow. You can bring each of them back.",
    sections: [
      {
        heading: "The list",
        items: [
          { term: "A row", desc: "What was changed, where it is and when. Open run shows the work that changed it." },
          { term: "Only noted", desc: "For a setting that holds a secret the old value is not kept, so there is nothing to bring back." },
          { term: "Only one run", desc: "Below the list. With the ID of a run it shows only what that run changed." },
        ],
      },
      {
        heading: "Bring back",
        items: [
          { term: "What it does", desc: "It becomes what it was before the change. For a file, everything that was changed in it since then is lost." },
          { term: "Delete instead", desc: "When there was no such file before, bringing back that moment deletes it. The question says so first." },
          { term: "Brought back", desc: "Each backup is used once." },
        ],
      },
    ],
    tips: [
      "What happened stays in the log, also after you bring something back.",
    ],
    related: [
      { id: "configcenter", label: "Config Center" },
      { id: "analyst", label: "Analyst" },
    ],
  },

  configcenter: {
    title: "Config Center",
    intro:
      "Every setting of AGEZT. Search for one, or choose a group.",
    sections: [
      {
        heading: "Finding a setting",
        items: [
          { term: "Search", desc: "Looks in the names, the explanations and the technical names of all settings at once." },
          { term: "Common", desc: "What people change most, with the settings that belong together in one form." },
        ],
      },
      {
        heading: "Changing one",
        items: [
          { term: "Change", desc: "The form says whether it takes effect at once or after AGEZT is started again." },
          { term: "Stored", desc: "A secret is saved. It is never shown again; you can replace it or remove it." },
          { term: "Set in the environment of AGEZT", desc: "Whoever started AGEZT gave this value, and it counts more than what is saved here." },
        ],
      },
      {
        heading: "More",
        items: [
          { term: "Values for agents", desc: "What your agents can look up while they work. You decide who may read each value and whether you are asked first." },
          { term: "What AGEZT runs with", desc: "The settings that reached AGEZT, by name, and the folders it uses." },
        ],
      },
    ],
    related: [
      { id: "policy", label: "Policy" },
      { id: "models", label: "Models & Keys" },
    ],
  },

  connections: {
    title: "Connections",
    intro:
      "What AGEZT is connected to right now: AI providers, channels, MCP servers and other computers that run AGEZT.",
    sections: [
      {
        heading: "Overview",
        items: [
          { term: "A row", desc: "Names what works. A line in colour says what does not, and why." },
          { term: "The button", desc: "Opens the page where that kind of connection is managed." },
        ],
      },
      {
        heading: "Add a provider",
        items: [
          { term: "Services that need a key", desc: "Paste the key, and choose whether all agents use this service by default." },
          { term: "Services that need no key", desc: "Usually a program on this computer, such as Ollama." },
          { term: "Not in the list", desc: "Any service that speaks like OpenAI or Anthropic works, by its address." },
        ],
      },
    ],
    related: [
      { id: "models", label: "Models & Keys" },
      { id: "channels", label: "Channels" },
      { id: "mcp", label: "MCP Servers" },
    ],
  },

  models: {
    title: "Models & Keys",
    intro:
      "The AI services your agents think with, and the keys for them.",
    sections: [
      {
        heading: "Services",
        items: [
          { term: "Ready to use", desc: "These have a key. Open one for its models, prices and keys." },
          { term: "Do you pay for ChatGPT?", desc: "Sign in with your account and use your plan. No key is needed." },
          { term: "Add another service", desc: "The well-known ones come first. The search finds services and models." },
          { term: "Update the list", desc: "Fetches the newest services, models and prices from models.dev." },
        ],
      },
      {
        heading: "Keys",
        items: [
          { term: "Several keys", desc: "A service can hold more than one. One of them is in use; Use changes that." },
          { term: "Safe", desc: "A saved key is never shown again, only its last characters." },
        ],
      },
    ],
    tips: [
      "Where you choose a model, only models that can run are offered. If one is missing, its service has no key.",
    ],
    related: [
      { id: "setup", label: "Setup" },
      { id: "chains", label: "Fallback Chains" },
    ],
  },

  chains: {
    title: "Fallback Chains",
    intro:
      "Lists of models that stand in for each other. When the first does not answer, the next one takes over.",
    sections: [
      {
        heading: "A chain",
        items: [
          { term: "The order", desc: "The first model is tried first. Move the others with the arrows." },
          { term: "No key, Not in the list", desc: "This model cannot run now. The next one is used instead." },
          { term: "Use as the default", desc: "Work that names no model uses this chain." },
          { term: "The name with @", desc: "How to write the chain where only text can be typed, such as in a setting." },
        ],
      },
      {
        heading: "Changing chains",
        items: [
          { term: "Save changes", desc: "Nothing counts until you save. Then it counts at once, everywhere the chain is used." },
          { term: "Rename and Delete", desc: "What still asks for the old name goes to the default chain." },
        ],
      },
    ],
    tips: [
      "Choose a chain where you would choose a model: for an agent, for a kind of work or in Chat.",
    ],
    related: [
      { id: "models", label: "Models & Keys" },
      { id: "agents", label: "Agents" },
    ],
  },

  approvals: {
    title: "Approvals",
    intro:
      "What an agent may only do with your yes. Each request shows everything that decides it before the buttons; your answer counts at once and the agent goes on.",
    sections: [
      {
        heading: "A request",
        items: [
          { term: "What will run", desc: "The exact input the agent wants to hand to the tool, whole." },
          { term: "Can it be undone?", desc: "What the daemon says about taking the action back. \"Not known\" means it did not say." },
          { term: "What could go wrong", desc: "The most likely costly way to misread the request." },
          { term: "Approve / Deny", desc: "Counts for this one request. If nobody answers before the time shown, it is denied by itself." },
          { term: "Allow for this run / Always allow", desc: "Stops the questions about this kind of action, for the rest of the run or for good. Take \"always\" back on the Policy page." },
          { term: "The shield in the header", desc: "The same requests from any page. It takes a yes only for a small request without a warning; the rest it sends here." },
        ],
      },
      {
        heading: "Already decided",
        items: [
          { term: "No answer", desc: "Nobody answered in time, so the daemon denied it. That is not a refusal you made." },
          { term: "Load older decisions", desc: "The list holds the latest fifty; the counts are of what is loaded." },
        ],
      },
    ],
    tips: [
      "A yes does not last: the next time an agent wants the same thing, it asks again.",
      "Trust web content and auto-approve forge, both in Chat, let work through without asking here.",
    ],
    related: [
      { id: "policy", label: "Policy" },
      { id: "chat", label: "Chat" },
      { id: "runs", label: "Runs" },
    ],
  },

  policy: {
    title: "Policy",
    intro:
      "What your agents may do alone, what they have to ask you first, and what they may never do.",
    sections: [
      {
        heading: "What agents may do",
        items: [
          { term: "The sentence on top", desc: "Counts all kinds of action. Below it stand the ones that differ from the rest." },
          { term: "Change", desc: "Choose for one kind of action: always, ask, or never. It counts at once." },
          { term: "When something needs your yes", desc: "AGEZT asks you and waits, says yes by itself, or says no by itself." },
        ],
      },
      {
        heading: "Always blocked",
        items: [
          { term: "Phrases you blocked", desc: "An action that contains the phrase never runs, whatever else is allowed. You can remove your own." },
          { term: "Phrases blocked by AGEZT itself", desc: "They come with AGEZT and cannot be removed." },
        ],
      },
      {
        heading: "Try it",
        items: [
          { term: "Would this be allowed?", desc: "Says what would happen to an action. Nothing runs." },
          { term: "Would this secret be removed?", desc: "Shows how a text looks after secrets are taken out. The text is not stored." },
        ],
      },
      {
        heading: "What was decided",
        items: [
          { term: "The list", desc: "The latest answers. Open run shows the work that asked." },
        ],
      },
    ],
    related: [
      { id: "approvals", label: "Approvals" },
    ],
  },

  "execution-profiles": {
    title: "Execution Profiles",
    intro:
      "The places where an agent can work: this computer, a sandbox, a container, or another machine.",
    sections: [
      {
        heading: "The list",
        items: [
          { term: "Ready to use", desc: "A run can go there now. Degraded means it is less isolated than was asked for." },
          { term: "Not available for runs", desc: "Not set up, or not for runs. The line says why." },
          { term: "Experimental", desc: "Few people use it, so a fault can go unnoticed. Try it with something small first." },
          { term: "Open one", desc: "Its isolation, network, files, secrets and limits, and the checks about it." },
          { term: "Health checks", desc: "What needs a look comes first, with how to fix it." },
        ],
      },
      {
        heading: "Changing it",
        items: [
          { term: "Run policy", desc: "Which places a run may use, and which never." },
          { term: "Set up", desc: "The address and settings of each one. A value set outside this console is shown but cannot be changed here." },
        ],
      },
    ],
    tips: [
      "Reload after you installed Docker or changed a machine.",
    ],
    related: [
      { id: "sandbox", label: "Sandbox" },
    ],
  },

  incident: {
    title: "Incident",
    intro:
      "One incident's full page: what the autonomy layer flagged, the agent it concerns, the evidence from the journal, and the actions that resolve it. Reached from Autonomy or from any incident badge.",
    sections: [
      {
        heading: "Reading the page",
        items: [
          {
            term: "Timeline",
            desc: "The journal events that led to the incident, newest first, so the sequence that produced the failure is readable rather than inferred.",
          },
          {
            term: "The agent",
            desc: "Who the incident is about, with its live state. Escalations raised by that agent appear alongside, since they are usually the same story.",
          },
        ],
      },
      {
        heading: "Acting on it",
        items: [
          {
            term: "Repair / wake / retire",
            desc: "The lifecycle controls, applied in context: attempt a self-repair, wake the agent to try again, or retire it if it should stop running at all.",
          },
          {
            term: "Resolve",
            desc: "Closes the incident. Resolving is recorded in the journal like any other decision, so the audit trail shows who called it done.",
          },
        ],
      },
    ],
    related: [
      { id: "autonomy", label: "Autonomy" },
      { id: "roster", label: "Roster" },
      { id: "runs", label: "Runs" },
    ],
  },
};
