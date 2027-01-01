// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { act, render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

const getJSON = vi.fn();
const postJSON = vi.fn();
vi.mock("@/app/api", async (orig) => ({
  HTTPError: (await orig<typeof import("@/app/api")>()).HTTPError,
  getJSON: (...a: unknown[]) => getJSON(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
}));

import { AuthGate, Login } from "./Login";
import { HTTPError } from "@/app/api";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/v2/dialog";
import { onSignedIn, tellSignedIn, tellSignedOut } from "@/app/api/signed-out";

afterEach(cleanup);
beforeEach(() => {
  getJSON.mockReset();
  postJSON.mockReset();
});

describe("AuthGate", () => {
  it("shows a session probe while auth state is unknown", () => {
    getJSON.mockReturnValue(new Promise(() => {}));
    render(
      <AuthGate>
        <div>app body</div>
      </AuthGate>,
    );
    expect(screen.getByText("Checking console session")).toBeTruthy();
    expect(screen.queryByText("app body")).toBeNull();
  });

  it("renders children when no password is required", async () => {
    getJSON.mockResolvedValue({ password_required: false, authed: true });
    render(
      <AuthGate>
        <div>app body</div>
      </AuthGate>,
    );
    await waitFor(() => expect(screen.getByText("app body")).toBeTruthy());
  });

  it("renders children when the probe fails (never locks out a usable console)", async () => {
    getJSON.mockRejectedValue(new Error("boom"));
    render(
      <AuthGate>
        <div>app body</div>
      </AuthGate>,
    );
    await waitFor(() => expect(screen.getByText("app body")).toBeTruthy());
  });

  it("shows the lock screen — not the app — when a password is required and not yet authed", async () => {
    getJSON.mockResolvedValue({ password_required: true, authed: false });
    render(
      <AuthGate>
        <div>app body</div>
      </AuthGate>,
    );
    await waitFor(() => expect(screen.getByText("Console locked")).toBeTruthy());
    expect(screen.queryByText("app body")).toBeNull();
  });

  it("reveals the app after a successful login (session now accepted)", async () => {
    // First probe (AuthGate): locked. After login, the re-probe sees the session.
    getJSON
      .mockResolvedValueOnce({ password_required: true, authed: false })
      .mockResolvedValue({ password_required: true, authed: true });
    postJSON.mockResolvedValue({ ok: true });
    render(
      <AuthGate>
        <div>app body</div>
      </AuthGate>,
    );
    await waitFor(() => expect(screen.getByText("Console locked")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Console password"), { target: { value: "hunter2" } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock console" }));
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/login", { password: "hunter2" }));
    await waitFor(() => expect(screen.getByText("app body")).toBeTruthy());
  });
});

describe("Login strict-mode trap", () => {
  it("warns (does not advance) when the session is minted but data routes still 401", async () => {
    // Login succeeds (cookie set) but the re-probe says still-not-authed —
    // exactly the strict-mode / old-daemon token-less case.
    postJSON.mockResolvedValue({ ok: true });
    getJSON.mockResolvedValue({ password_required: true, authed: false });
    const onAuthed = vi.fn();
    render(<Login onAuthed={onAuthed} />);
    fireEvent.change(screen.getByLabelText("Console password"), { target: { value: "hunter2" } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock console" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("strict mode"));
    expect(onAuthed).not.toHaveBeenCalled();
  });
});

describe("Login", () => {
  it("toggles password visibility", () => {
    const onAuthed = vi.fn();
    render(<Login onAuthed={onAuthed} />);
    const input = screen.getByLabelText("Console password") as HTMLInputElement;
    expect(input.type).toBe("password");
    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(input.type).toBe("text");
    fireEvent.click(screen.getByRole("button", { name: "Hide password" }));
    expect(input.type).toBe("password");
  });

  it("surfaces the error on a wrong password and does not advance", async () => {
    postJSON.mockRejectedValue(new Error("invalid password"));
    const onAuthed = vi.fn();
    render(<Login onAuthed={onAuthed} />);
    fireEvent.change(screen.getByLabelText("Console password"), { target: { value: "wrong" } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock console" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("invalid password"));
    expect(onAuthed).not.toHaveBeenCalled();
  });
});

describe("a refused password", () => {
  it.each([
    [401, "That is not the password."],
    [429, "Too many wrong tries"],
  ])("says what %i means", async (status, words) => {
    postJSON.mockRejectedValue(new HTTPError(status, "/api/login", `HTTP ${status}`));
    render(<Login onAuthed={() => {}} />);
    fireEvent.change(screen.getByLabelText("Console password"), { target: { value: "wrong" } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock console" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain(words));
  });
});

describe("a restart while the page is open", () => {
  it("leaves an open dialog open, whatever is done on the lock", async () => {
    getJSON.mockResolvedValueOnce({ password_required: true, authed: true });
    const close = vi.fn();
    render(
      <AuthGate>
        <Dialog open onOpenChange={close}>
          <DialogContent>
            <DialogTitle>Edit</DialogTitle>
            <DialogDescription>half written</DialogDescription>
          </DialogContent>
        </Dialog>
      </AuthGate>,
    );
    await screen.findByText("half written");
    await act(async () => void (await new Promise((r) => setTimeout(r, 20)))); // Radix listens a tick later
    getJSON.mockResolvedValue({ password_required: true, authed: false });
    act(() => tellSignedOut());
    const field = await screen.findByLabelText("Console password");
    fireEvent.pointerDown(field);
    fireEvent.focusIn(field);
    fireEvent.keyDown(field, { key: "Escape" });
    // Nor does the app hear its shortcuts, and what opens late is under the lock too.
    const app = vi.fn();
    window.addEventListener("keydown", app);
    fireEvent.keyDown(field, { key: "k", ctrlKey: true });
    window.removeEventListener("keydown", app);
    expect(app).not.toHaveBeenCalled();
    const late = document.body.appendChild(document.createElement("div"));
    await waitFor(() => expect(late.hasAttribute("inert")).toBe(true));
    late.remove();
    await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
    expect(close).not.toHaveBeenCalled();
  });

  const page = (
    <AuthGate>
      <input aria-label="draft" />
    </AuthGate>
  );

  it("locks over the page and keeps what was written", async () => {
    getJSON.mockResolvedValueOnce({ password_required: true, authed: true });
    const { container } = render(page);
    const draft = (await screen.findByLabelText("draft")) as HTMLInputElement;
    fireEvent.change(draft, { target: { value: "half a letter" } });

    getJSON.mockResolvedValueOnce({ password_required: true, authed: false });
    act(() => tellSignedOut());
    expect(await screen.findByText(/AGEZT was restarted/)).toBeTruthy();
    expect(container.hasAttribute("inert")).toBe(true);
    expect(document.activeElement).toBe(screen.getByLabelText("Console password"));

    // The stream keeps asking; that must not take the password away.
    getJSON.mockResolvedValue({ password_required: true, authed: false });
    fireEvent.change(screen.getByLabelText("Console password"), { target: { value: "hunter2" } });
    await act(async () => tellSignedOut());
    expect((screen.getByLabelText("Console password") as HTMLInputElement).value).toBe("hunter2");

    // An answer that was on its way before the login comes after it.
    let late = (_: unknown) => {};
    getJSON.mockReturnValueOnce(new Promise((r) => (late = r)));
    act(() => tellSignedOut());
    getJSON.mockResolvedValue({ password_required: true, authed: true });
    postJSON.mockResolvedValue({ ok: true });
    const back = vi.fn();
    const off = onSignedIn(back);
    fireEvent.click(screen.getByRole("button", { name: "Unlock console" }));
    await waitFor(() => expect(screen.queryByText("Console locked")).toBeNull());
    await act(async () => late({ password_required: true, authed: false }));
    expect(screen.queryByText("Console locked")).toBeNull();
    expect(back).toHaveBeenCalledTimes(1);
    expect(container.hasAttribute("inert")).toBe(false);
    expect((screen.getByLabelText("draft") as HTMLInputElement).value).toBe("half a letter");
    off();
  });

  it("opens when somebody signed in in another tab", async () => {
    getJSON.mockResolvedValueOnce({ password_required: true, authed: true });
    render(page);
    const draft = await screen.findByLabelText("draft");
    draft.focus();
    getJSON.mockResolvedValueOnce({ password_required: true, authed: false });
    act(() => tellSignedOut());
    await screen.findByText("Console locked");
    getJSON.mockResolvedValue({ password_required: true, authed: true });
    act(() => tellSignedIn());
    await waitFor(() => expect(screen.queryByText("Console locked")).toBeNull());
    expect(document.activeElement).toBe(draft);
  });

  it("asks for the new link when there is no password", async () => {
    getJSON.mockResolvedValueOnce({ password_required: false, authed: true });
    render(page);
    await screen.findByLabelText("draft");
    getJSON.mockResolvedValue({ password_required: false, authed: false });
    act(() => tellSignedOut());
    expect(await screen.findByText("This link is no longer valid")).toBeTruthy();
  });

  it("stays open when the daemon is only away", async () => {
    getJSON.mockResolvedValueOnce({ password_required: true, authed: true });
    render(page);
    await screen.findByLabelText("draft");
    getJSON.mockRejectedValue(new Error("away"));
    await act(async () => tellSignedOut());
    expect(screen.queryByText("Console locked")).toBeNull();
  });
});
