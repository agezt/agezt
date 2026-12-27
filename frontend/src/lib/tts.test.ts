// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fetchSpeech, playBlob, speak, resetServerTTS, stopSpeech } from "@/lib/tts";

beforeEach(() => resetServerTTS());
afterEach(() => vi.restoreAllMocks());

function mockFetchOnce(impl: (url: string, init: RequestInit) => unknown) {
  vi.stubGlobal("fetch", vi.fn(impl) as unknown as typeof fetch);
}

describe("fetchSpeech", () => {
  it("returns the audio blob on success", async () => {
    const audio = new Blob([new Uint8Array([1, 2, 3])], { type: "audio/mpeg" });
    mockFetchOnce(async () => ({ ok: true, status: 200, blob: async () => audio }));
    const got = await fetchSpeech("hello");
    expect(got).toBe(audio);
  });

  it("backs off after a 501 but retries later so a restarted daemon can enable TTS", async () => {
    vi.useFakeTimers();
    const f = vi.fn(async () => ({ ok: false, status: 501, blob: async () => new Blob() }));
    vi.stubGlobal("fetch", f as unknown as typeof fetch);
    expect(await fetchSpeech("hi")).toBeNull();
    expect(await fetchSpeech("again")).toBeNull();
    expect(f).toHaveBeenCalledTimes(1); // second call short-circuited
    vi.advanceTimersByTime(30_001);
    expect(await fetchSpeech("after restart")).toBeNull();
    expect(f).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
    resetServerTTS();
  });

  it("returns null on a network error rather than throwing", async () => {
    mockFetchOnce(async () => {
      throw new Error("offline");
    });
    expect(await fetchSpeech("hi")).toBeNull();
  });

  it("returns null for non-501 failures and empty successful audio", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 429, blob: async () => new Blob() })
      .mockResolvedValueOnce({ ok: true, status: 200, blob: async () => new Blob() });
    vi.stubGlobal("fetch", f as unknown as typeof fetch);
    await expect(fetchSpeech("limited")).resolves.toBeNull();
    await expect(fetchSpeech("empty")).resolves.toBeNull();
  });

  it("returns null for empty text without calling the server", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f as unknown as typeof fetch);
    expect(await fetchSpeech("   ")).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });
});

// fakeAudio captures the handlers so a test can drive playback to completion.
class FakeAudio {
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  paused = false;
  played = false;
  constructor(public src: string) {}
  play() {
    this.played = true;
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
}

describe("playBlob", () => {
  beforeEach(() => {
    vi.stubGlobal("Audio", FakeAudio as unknown as typeof Audio);
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn(() => "blob:fake"),
      revokeObjectURL: vi.fn(),
    } as unknown as typeof URL);
  });

  it("plays the blob and resolves done when playback ends", async () => {
    const created: FakeAudio[] = [];
    vi.stubGlobal(
      "Audio",
      class extends FakeAudio {
        constructor(src: string) {
          super(src);
          created.push(this);
        }
      } as unknown as typeof Audio,
    );
    const u = playBlob(new Blob(["x"]));
    expect(created[0].played).toBe(true);
    let done = false;
    u.done.then(() => (done = true));
    created[0].onended?.();
    await u.done;
    expect(done).toBe(true);
    expect((URL.revokeObjectURL as unknown as ReturnType<typeof vi.fn>)).toHaveBeenCalled();
  });

  it("stop() pauses and resolves done (barge-in)", async () => {
    const u = playBlob(new Blob(["x"]));
    u.stop();
    await expect(u.done).resolves.toBeUndefined();
  });

  it("finishes only once and tolerates pause failures", async () => {
    const created: FakeAudio[] = [];
    vi.stubGlobal(
      "Audio",
      class extends FakeAudio {
        constructor(src: string) {
          super(src);
          created.push(this);
        }
        pause() {
          throw new Error("already gone");
        }
      } as unknown as typeof Audio,
    );
    const u = playBlob(new Blob(["x"]));
    created[0].onended?.();
    created[0].onerror?.();
    expect(() => u.stop()).not.toThrow();
    await u.done;
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
  });
});

describe("speak fallback", () => {
  it("says it with the browser's voice when the audio cannot be played", async () => {
    const browserSpeak = vi.fn();
    vi.stubGlobal("speechSynthesis", { cancel: vi.fn(), speak: browserSpeak });
    vi.stubGlobal("SpeechSynthesisUtterance", class { constructor(public text: string) {} });
    vi.stubGlobal("Audio", class { play() { return Promise.reject(new Error("blocked")); } pause() {} } as unknown as typeof Audio);
    vi.stubGlobal("URL", { createObjectURL: () => "blob:x", revokeObjectURL: vi.fn() } as unknown as typeof URL);
    mockFetchOnce(async () => ({ ok: true, status: 200, blob: async () => new Blob(["audio"]) }));
    const u = await speak("hello");
    await vi.waitFor(() => expect(browserSpeak).toHaveBeenCalledTimes(1));
    u.stop();
    await u.done;
  });

  it("uses the browser voice when server TTS is unavailable", async () => {
    // No speechSynthesis in jsdom → browserUtterance settles immediately, proving
    // speak() degrades without hanging when /api/tts returns nothing.
    mockFetchOnce(async () => ({ ok: false, status: 501, blob: async () => new Blob() }));
    const u = await speak("the lights are off");
    u.stop();
    await expect(u.done).resolves.toBeUndefined();
    resetServerTTS();
  });

  it("stops the active server-audio utterance through the shared stop seam", async () => {
    const pause = vi.fn();
    vi.stubGlobal(
      "Audio",
      class {
        onended: (() => void) | null = null;
        onerror: (() => void) | null = null;
        play() { return Promise.resolve(); }
        pause = pause;
      } as unknown as typeof Audio,
    );
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn(() => "blob:active"),
      revokeObjectURL: vi.fn(),
    } as unknown as typeof URL);
    mockFetchOnce(async () => ({ ok: true, status: 200, blob: async () => new Blob(["audio"]) }));

    await speak("hello");
    stopSpeech();
    expect(pause).toHaveBeenCalledTimes(1);
  });

  it("uses and stops browser speech synthesis when it is supported", async () => {
    const cancel = vi.fn();
    const browserSpeak = vi.fn();
    vi.stubGlobal("speechSynthesis", { cancel, speak: browserSpeak });
    class FakeSpeechUtterance {
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(public text: string) {}
    }
    vi.stubGlobal("SpeechSynthesisUtterance", FakeSpeechUtterance);
    mockFetchOnce(async () => ({ ok: false, status: 501, blob: async () => new Blob() }));

    const utterance = await speak("browser reply");
    const spoken = browserSpeak.mock.calls[0][0] as FakeSpeechUtterance;
    expect(spoken.text).toBe("browser reply");
    utterance.stop();
    spoken.onend?.();
    await utterance.done;
    expect(cancel).toHaveBeenCalled();
  });
});
