import { expect, it } from "vitest";
import * as chat from "./chat";
import * as conversations from "./conversations";
import * as appearance from "./appearance";
import * as schedules from "./schedules";
import * as rosterform from "./rosterform";
import * as agentshared from "./agentshared";
import * as workflowcanvas from "./workflowcanvas";
import * as data from "./data";

it("handles CRLF event boundaries", () => {
  expect(chat.parseSSEChunk('data: {"kind":"done"}' + "\n\n" + "tail").frames.length).toEqual(1);
  expect(chat.parseSSEChunk('data: {"kind":"done"}' + "\r\n\r\n" + "tail").frames.length).toEqual(1);
});

it("drops stale prompt tokens on a new request", () => {
  const first = chat.foldChatFrame(chat.newTurn(), {
    kind: "llm.response",
    payload: { usage: { input_tokens: 50 } },
  });
  const next = chat.foldChatFrame(first, { kind: "llm.request", payload: { context_chars: 400 } });
  for (const input_tokens of [20, 0]) {
    const result = chat.foldChatFrame(next, { kind: "llm.response", payload: { usage: { input_tokens } } });
    expect(result.context?.lastInputTokens).toBe(input_tokens);
  }
});

it("clears prior role counts if new request omits them", () => {
  const first = chat.foldChatFrame(chat.newTurn(), {
    kind: "llm.request",
    payload: { context_chars: 1, context_by_role: { user: 1 } },
  });
  const second = chat.foldChatFrame(first, {
    kind: "llm.request",
    payload: { context_chars: 2, context_by_role: { user: 2 } },
  });
  expect(second.context?.byRole?.user).toBe(2);
  const third = chat.foldChatFrame(second, { kind: "llm.request", payload: { context_chars: 3 } });
  expect(third.context?.byRole).toBeUndefined();
});

it("finds final answers from non-streaming providers", () => {
  for (const streamedText of ["Result", ""]) {
    const turn: chat.ChatTurn = { ...chat.newTurn(), status: "done", answer: "Result", streamedText };
    const text = conversations.conversationText({
      id: "x",
      title: "q",
      updatedAt: 1,
      messages: [{ role: "assistant", turn }],
    });
    expect(text).toContain("result");
  }
});

it("clips chat previews at whole characters", () => {
  expect(
    /^[^\uD800-\uDFFF]*$/u.test(conversations.deriveTitle([{ role: "user", text: "x".repeat(38) + "😀end" }])),
  ).toEqual(true);
  expect(
    /^[^\uD800-\uDFFF]*$/u.test(conversations.deriveTitle([{ role: "user", text: "x".repeat(39) + "😀end" }])),
  ).toEqual(true);
});

it("keeps console names valid at the character boundary", () => {
  expect(
    /^[^\uD800-\uDFFF]*$/u.test(
      appearance.parseAppearanceJSON(JSON.stringify({ consoleName: "x".repeat(30) + "😀z" })).consoleName || "",
    ),
  ).toEqual(true);
  expect(
    /^[^\uD800-\uDFFF]*$/u.test(
      appearance.parseAppearanceJSON(JSON.stringify({ consoleName: "x".repeat(31) + "😀z" })).consoleName || "",
    ),
  ).toEqual(true);
});

it("displays JSON null as null", () => {
  expect(schedules.schedulePayloadContract("tool", "{}")).toEqual("The tool gets this object each time.");
  expect(schedules.schedulePayloadContract("tool", "null")).toEqual("The tool gets this null each time.");
});

it("never returns a fractional minute to a time input", () => {
  expect(schedules.minutesToTime(-1)).toEqual("09:00");
  expect(schedules.minutesToTime(60.5)).toEqual("09:00");
});

it("rejects partial numbers in cycle previews", () => {
  expect(rosterform.rosterDraftLifecycle({ lifecycleMaxCycles: "bad" }).max_cycles).toEqual(0);
  expect(rosterform.rosterDraftLifecycle({ lifecycleMaxCycles: "3x" }).max_cycles).toEqual(0);
});

it("rejects dollar values that overflow microcents", () => {
  expect(agentshared.usdToMc("$1")).toEqual(1000000000);
  expect(agentshared.usdToMc("1e305")).toEqual(null);
});

it("refuses integer caps that silently change when parsed", () => {
  expect(typeof rosterform.profileFields(rosterform.rosterFormInput({ lifecycleMaxCycles: "42" }))).toEqual(
    "object",
  );
  expect(
    typeof rosterform.profileFields(rosterform.rosterFormInput({ lifecycleMaxCycles: "9007199254740993" })),
  ).toEqual("string");
});

it("preserves quotes in workflow input keys", () => {
  expect(
    Object.keys(JSON.parse(workflowcanvas.workflowInputDraft(["{{trigger.payload." + "city" + "}}"]) || "{}"))[0],
  ).toEqual("city");
  expect(
    Object.keys(JSON.parse(workflowcanvas.workflowInputDraft(["{{trigger.payload." + 'a"b' + "}}"]) || "{}"))[0],
  ).toEqual('a"b');
});

it("saves unchanged tag arrays without adding quote characters", () => {
  expect(
    data.coerceField(
      { name: "tags", type: "tags" },
      data.recordFormValues([{ name: "tags", type: "tags" }], { id: "r", fields: { tags: "a,b" } }).tags,
    ),
  ).toEqual(["a", "b"]);
  expect(
    data.coerceField(
      { name: "tags", type: "tags" },
      data.recordFormValues([{ name: "tags", type: "tags" }], { id: "r", fields: { tags: ["a", "b"] } }).tags,
    ),
  ).toEqual(["a", "b"]);
});
