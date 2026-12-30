import { expect, it } from "vitest";
import * as language from "./language";
import * as markdown from "./markdown";
import * as datalakedate from "./datalakedate";
import * as commands from "./commands";
import * as conversations from "./conversations";
import * as channelSessions from "./channelSessions";

it("treats nested dotfiles like bare dotfiles", () => {
  expect(language.extOf(".gitignore")).toEqual("");
  expect(language.extOf("src/.gitignore")).toEqual("");
});

it("recognizes Windows filename shortcuts", () => {
  expect(language.languageFor("src/Makefile")).toEqual("makefile");
  expect(language.languageFor("src\\Makefile")).toEqual("makefile");
});

it("returns a language string even for unknown inherited names", () => {
  expect(typeof language.languageFor("x.xxx")).toEqual("string");
  expect(typeof language.languageFor("x.constructor")).toEqual("string");
});

it("keeps math delimiters inside inline code", () => {
  expect(markdown.parseInline("`hi`")[0].v).toEqual("hi");
  expect(markdown.parseInline("`\\(hi\\)`")[0].v).toEqual("\\(hi\\)");
});

it("longer fences can contain shorter fences", () => {
  expect((markdown.parseMarkdown("```js\nabc\n```")[0] as { v: string }).v).toEqual("abc");
  expect((markdown.parseMarkdown("````md\n```\nx\n```\n````")[0] as { v: string }).v).toEqual("```\nx\n```");
});

it("escaped pipes stay inside the table cell", () => {
  expect((markdown.parseMarkdown("a|b\n---|---\n1|2")[0] as { rows: string[][] }).rows[0]).toEqual(["1", "2"]);
  expect((markdown.parseMarkdown("a|b\n---|---\n1\\|2|3")[0] as { rows: string[][] }).rows[0]).toEqual([
    "1|2",
    "3",
  ]);
});

it("rejects mismatched table delimiter counts", () => {
  expect(markdown.parseMarkdown("a|b\n---|---")[0].t).toEqual("table");
  expect(markdown.parseMarkdown("a|b\n---")[0].t).toEqual("p");
});

it("retains balanced parentheses in a link destination", () => {
  expect((markdown.parseInline("[a](https://a.com/b)")[0] as { href: string }).href).toEqual("https://a.com/b");
  expect((markdown.parseInline("[a](https://a.com/b(c))")[0] as { href: string }).href).toEqual(
    "https://a.com/b(c)",
  );
});

it("rejects a three-digit day instead of silently shortening it", () => {
  expect(datalakedate.dayKey("2026-9-10")).toEqual("2026-09-10");
  expect(datalakedate.dayKey("2026-9-100")).toEqual("");
});

it("prioritizes even late literal matches over fuzzy matches", () => {
  expect(
    commands.filterCommands(
      [
        { id: "a", label: "x".repeat(10) + "go", group: "View", run: () => {} },
        { id: "b", label: "g-o", group: "View", run: () => {} },
      ],
      "go",
    )[0].id,
  ).toEqual("a");
  expect(
    commands.filterCommands(
      [
        { id: "a", label: "x".repeat(1100) + "go", group: "View", run: () => {} },
        { id: "b", label: "g-o", group: "View", run: () => {} },
      ],
      "go",
    )[0].id,
  ).toEqual("a");
});

it("deleting the active thread selects the most recently updated one", () => {
  expect(
    conversations.deleteConversation(
      {
        activeId: "a",
        conversations: ["a", "b", "c"].map((id, i) => ({ id, title: id, messages: [], updatedAt: [1, 4, 2][i] })),
      },
      "a",
      () => "n",
      10,
    ).activeId,
  ).toEqual("b");
  expect(
    conversations.deleteConversation(
      {
        activeId: "a",
        conversations: ["a", "b", "c"].map((id, i) => ({ id, title: id, messages: [], updatedAt: [1, 2, 4][i] })),
      },
      "a",
      () => "n",
      10,
    ).activeId,
  ).toEqual("c");
});

it("separates senders even when fields contain a pipe", () => {
  expect(
    channelSessions.sessionsFromInboxThreads(
      [
        ["a", "b"],
        ["a", "c"],
      ].map(([channel_id, sender], i) => ({
        correlation_id: String(i),
        channel_id,
        messages: [{ direction: "in", sender }],
      })),
    ).length,
  ).toEqual(2);
  expect(
    channelSessions.sessionsFromInboxThreads(
      [
        ["a|b", "c"],
        ["a", "b|c"],
      ].map(([channel_id, sender], i) => ({
        correlation_id: String(i),
        channel_id,
        messages: [{ direction: "in", sender }],
      })),
    ).length,
  ).toEqual(2);
});
