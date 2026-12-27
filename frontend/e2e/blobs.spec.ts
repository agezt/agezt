import { test, expect } from "@playwright/test";

const URL = process.env.AGEZT_WEBUI_URL;

// The console reads an agent's picture, PDF and spoken answer with its token and shows them
// from a blob: address. Its policy (kernel/webui, setSecurityHeaders) refused all three, and
// only a real browser applies a policy.
test("the console's policy lets the page show what it read, and run nothing of it", async ({ page }) => {
  expect(URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(URL!, { waitUntil: "domcontentloaded" });
  const refused = await page.evaluate(async () => {
    const out: string[] = [];
    document.addEventListener("securitypolicyviolation", (e) => out.push(e.effectiveDirective));
    const blob = (type: string) => window.URL.createObjectURL(new Blob(["x"], { type }));
    const add = (tag: string, src: string) => {
      const el = document.createElement(tag);
      el.setAttribute("src", src);
      document.body.append(el);
    };
    add("img", blob("image/png"));
    add("audio", blob("audio/wav"));
    add("iframe", blob("application/pdf"));
    add("script", blob("text/javascript"));
    await new Promise((r) => setTimeout(r, 1000));
    return out;
  });
  expect(refused).toEqual(["script-src-elem"]);
});

// A PDF has no sandbox (Chrome shows none in one), so a page in disguise must be harmless
// there: a frame made from a blob keeps the policy of the page that made it.
test("a page that an agent wrote cannot act in a frame made from a blob", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(URL!, { waitUntil: "domcontentloaded" });
  const got = await page.evaluate(async () => {
    const w = window as unknown as { reached?: string; sent?: string };
    window.addEventListener("message", (e) => (w.sent = String(e.data)));
    const html = `<h1>shown</h1><script>parent.reached = "script"; parent.postMessage("script", "*")</script><img src="x" onerror="parent.reached = 'handler'">`;
    const frame = document.createElement("iframe");
    frame.src = window.URL.createObjectURL(new Blob([html], { type: "text/html" }));
    document.body.append(frame);
    await new Promise((r) => setTimeout(r, 1000));
    return { shown: frame.contentDocument?.querySelector("h1")?.textContent, reached: w.reached, sent: w.sent };
  });
  expect(got).toEqual({ shown: "shown", reached: undefined, sent: undefined });
});
