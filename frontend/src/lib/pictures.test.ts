// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { picturesAmong, picturesFor } from "@/lib/pictures";
import { loadStore, saveStore, type Msg } from "@/lib/conversations";
import { newTurn } from "@/lib/chat";

const said = (text: string, images?: string[]): Msg => ({ role: "user", text, images });
const answer: Msg = { role: "assistant", turn: newTurn() };

describe("picturesFor", () => {
  const thread = [said("what is this?", ["data:a"]), answer];

  it("sends the pictures of the message itself", () => {
    expect(picturesFor(thread, ["data:b"])).toEqual(["data:b"]);
  });

  it("shows the last pictures again to a question about them", () => {
    expect(picturesFor(thread)).toEqual(["data:a"]);
  });

  it("leaves out pictures from long ago and those a reload has dropped", () => {
    const later = Array.from({ length: 3 }, () => [said("more"), answer]).flat();
    expect(picturesFor([...thread, ...later])).toBeUndefined();
    expect(picturesFor([said("x", [""])])).toBeUndefined();
    expect(picturesFor([], [""])).toEqual([]);
  });
});

describe("picturesAmong", () => {
  it("takes only pictures", () => {
    const png = new File(["x"], "a.png", { type: "image/png" });
    expect(picturesAmong([png, new File(["x"], "a.txt", { type: "text/plain" })])).toEqual([png]);
    expect(picturesAmong(null)).toEqual([]);
  });
});

describe("the stored conversation", () => {
  beforeEach(() => localStorage.clear());

  it("keeps that there was a picture, not the picture", () => {
    const store = loadStore(() => "c1", 1);
    store.conversations[0].messages = [said("what is this?", ["data:image/jpeg;base64,AAAA"])];
    saveStore(store);
    expect(JSON.stringify(localStorage)).not.toContain("base64");
    expect(loadStore(() => "c1", 1).conversations[0].messages).toEqual([said("what is this?", [""])]);
    expect(store.conversations[0].messages[0]).toHaveProperty("images", ["data:image/jpeg;base64,AAAA"]);
  });
});
