// Runs in the page, in a world of its own: the page cannot see or change it.
(op, arg) => {
  const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
  const roots = (root) => {
    const out = [root];
    for (let i = 0; i < out.length; i++) for (const el of out[i].querySelectorAll("*")) if (el.shadowRoot) out.push(el.shadowRoot);
    return out;
  };
  const query = (root, css) => roots(root).flatMap((r) => [...r.querySelectorAll(css)]);
  const label = (el) => /^(button|submit|reset)$/i.test(el.type || "") && el.tagName === "INPUT" ? el.value : (el.innerText ?? el.textContent);
  const visible = (el) => {
    const s = getComputedStyle(el), r = el.getBoundingClientRect();
    return s.visibility !== "hidden" && s.display !== "none" && r.width > 0 && r.height > 0;
  };
  const roleOf = (el) => {
    const explicit = el.getAttribute("role");
    if (explicit) return explicit;
    const tag = el.tagName.toLowerCase(), type = (el.getAttribute("type") || "").toLowerCase();
    if (tag === "a") return "link";
    if (tag === "button" || tag === "summary") return "button";
    if (tag === "select") return "combobox";
    if (tag === "textarea") return "textbox";
    if (/^h[1-6]$/.test(tag)) return "heading";
    if (tag === "input") return /^(button|submit|reset|image)$/.test(type) ? "button" : type === "checkbox" || type === "radio" ? type : "textbox";
    return "element";
  };
  const nameOf = (el) => norm(el.getAttribute("aria-label") || (el.labels && el.labels[0] && el.labels[0].innerText) || el.getAttribute("title") || el.getAttribute("alt") ||
    el.getAttribute("placeholder") || label(el)).slice(0, 160);

  // Selectors are those of Playwright that are in common use: CSS (with :has-text, :text,
  // :text-is and :visible at the end), text=, xpath=, role=, nth=, joined with >>.
  const unquote = (s) => { const m = /^(["'])([\s\S]*)\1$/.exec(s.trim()); return m ? [m[2], true] : [s.trim(), false]; };
  const byText = (root, text, exact) => {
    const want = norm(text).toLowerCase(), hit = (el) => { const t = norm(label(el)); return exact ? t === norm(text) : t.toLowerCase().includes(want); };
    const all = query(root, "*").filter((el) => !/^(HTML|HEAD|SCRIPT|STYLE|NOSCRIPT|TITLE)$/.test(el.tagName) && hit(el));
    return all.filter((el) => ![...el.children].some((c) => all.includes(c)));
  };
  const one = (root, part) => {
    part = part.trim();
    let m;
    if ((m = /^text=([\s\S]*)$/.exec(part))) return byText(root, ...unquote(m[1]));
    if (/^["'][\s\S]*["']$/.test(part)) return byText(root, ...unquote(part));
    if ((m = /^(?:xpath=)([\s\S]*)$/.exec(part)) || (m = /^(\.?\/\/[\s\S]*|\(\/\/[\s\S]*)$/.exec(part))) {
      const doc = root.ownerDocument || root, r = doc.evaluate(m[1], root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
      return Array.from({ length: r.snapshotLength }, (_, i) => r.snapshotItem(i)).filter((n) => n.nodeType === 1);
    }
    if ((m = /^role=([\w-]+)(?:\[name=(["'])([\s\S]*)\2(?:\s*[is])?\])?$/.exec(part)))
      return query(root, "*").filter((el) => roleOf(el) === m[1] && (m[3] === undefined || nameOf(el).toLowerCase().includes(m[3].toLowerCase())));
    if ((m = /^css=([\s\S]*)$/.exec(part))) part = m[1].trim();
    if ((m = /^([\s\S]*?):visible$/.exec(part))) return one(root, m[1] || "*").filter(visible);
    if ((m = /^([\s\S]*?):(has-text|text-is|text)\(\s*(["'])([\s\S]*)\3\s*\)$/.exec(part))) {
      const want = norm(m[4]).toLowerCase(), found = one(root, m[1] || "*");
      if (m[2] === "text-is") return found.filter((el) => norm(label(el)) === norm(m[4]));
      const has = found.filter((el) => norm(label(el)).toLowerCase().includes(want));
      return m[2] === "text" || !m[1] ? has.filter((el) => !has.some((o) => o !== el && el.contains(o))) : has;
    }
    return query(root, part);
  };
  const find = (selector) => {
    let found = [document];
    for (const part of selector.split(/\s*>>\s*(?=(?:[^"']*["'][^"']*["'])*[^"']*$)/)) {
      const m = /^nth=(-?\d+)$/.exec(part);
      found = m ? found.slice(+m[1]).slice(0, 1) : [...new Set(found.flatMap((r) => one(r, part)))];
    }
    return found;
  };
  const pick = (selector) => { const all = find(selector); return all.find(visible) || all[0]; };
  const off = (el) => Boolean(el.disabled || el.closest?.("fieldset:disabled") || el.getAttribute("aria-disabled") === "true");
  const told = (el) => "<" + el.tagName.toLowerCase() + (el.id ? ` id="${el.id}"` : "") + "> " + JSON.stringify(nameOf(el).slice(0, 60));
  const changed = (el) => { el.dispatchEvent(new Event("input", { bubbles: true, composed: true })); el.dispatchEvent(new Event("change", { bubbles: true })); };

  if (arg?.site && location.origin !== arg.site) return { fatal: "the page went to another site, " + location.origin };
  switch (op) {
    case "find": {
      const el = pick(arg.selector);
      return el ? { found: true, visible: visible(el) } : { found: false };
    }
    // Where to click: the middle of the element, once nothing lies over it.
    case "point": {
      let el = pick(arg.selector);
      if (!el) return { why: "it is not on the page" };
      if (!visible(el)) { // the box of a styled checkbox is hidden and its label is not
        const l = el.labels && [...el.labels].find(visible);
        if (!l) return { why: "it is on the page but not visible" };
        el = l;
      }
      if (off(el)) return { why: "it is disabled" };
      let r = el.getBoundingClientRect();
      if (r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth) {
        el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
      }
      // A link over two lines has nothing in the middle of its box.
      r = [...el.getClientRects()].filter((q) => q.width > 0 && q.height > 0).sort((a, b) => b.width * b.height - a.width * a.height)[0] || el.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      let hit = document.elementFromPoint(x, y);
      while (hit && hit.shadowRoot && hit.shadowRoot.elementFromPoint(x, y) && hit.shadowRoot.elementFromPoint(x, y) !== hit) hit = hit.shadowRoot.elementFromPoint(x, y);
      const inside = (a, n) => { for (; n; n = n.parentNode || n.host) if (n === a) return true; return false; };
      const l = hit && hit.closest && hit.closest("label");
      if (hit && !inside(el, hit) && !(l && l.control === el)) return { why: "something lies over it: " + told(hit) };
      if (!hit) return { why: "it cannot be scrolled into view" };
      return { ok: true, x, y };
    }
    case "focus": {
      const el = pick(arg.selector);
      if (!el || !visible(el)) return { why: el ? "it is on the page but not visible" : "it is not on the page" };
      if (off(el)) return { why: "it is disabled" };
      el.scrollIntoView({ block: "nearest", behavior: "instant" });
      el.focus();
      return { ok: true };
    }
    case "fill": {
      const el = pick(arg.selector);
      if (!el || !visible(el)) return { why: el ? "it is on the page but not visible" : "it is not on the page" };
      if (off(el) || el.readOnly) return { why: "it cannot be changed now" };
      el.scrollIntoView({ block: "nearest", behavior: "instant" });
      el.focus();
      if (el.isContentEditable) {
        const range = document.createRange(); range.selectNodeContents(el);
        const s = getSelection(); s.removeAllRanges(); s.addRange(range);
        if (arg.value === "") document.execCommand("delete"); else document.execCommand("insertText", false, arg.value);
        return { ok: true };
      }
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLInputElement ? HTMLInputElement.prototype : null;
      if (!proto || /^(checkbox|radio|file|button|submit|reset|image)$/i.test(el.type)) return { fatal: "it takes no text: " + told(el) };
      Object.getOwnPropertyDescriptor(proto, "value").set.call(el, arg.value);
      if (el.value !== arg.value && el.value === "" && arg.value !== "") return { fatal: `a field of type ${el.type} does not take ${JSON.stringify(arg.value)}` };
      changed(el);
      return { ok: true };
    }
    case "select": {
      const el = pick(arg.selector);
      if (!el || (!visible(el) && !el.options)) return { why: el ? "it is on the page but not visible" : "it is not on the page" };
      if (!el.options) return { fatal: "it is not a list to choose from: " + told(el) };
      if (off(el)) return { why: "it is disabled" };
      const options = [...el.options], o = options.find((o) => o.value === arg.value) || options.find((o) => norm(o.label) === norm(arg.value)) || options.find((o) => norm(o.label).toLowerCase() === norm(arg.value).toLowerCase());
      if (!o) return { why: "it has no such choice; there are: " + options.slice(0, 30).map((o) => JSON.stringify(norm(o.label))).join(", ") };
      if (el.multiple) o.selected = true; else el.value = o.value, el.selectedIndex = o.index;
      changed(el);
      return { ok: true };
    }
    case "checked": {
      const el = pick(arg.selector);
      if (!el) return { why: "it is not on the page" };
      const c = (typeof el.checked !== "boolean" && el.closest("label")?.control) || el;
      const aria = c.getAttribute("aria-checked");
      if (typeof c.checked !== "boolean" && aria === null) return { fatal: "it cannot be checked: " + told(c) };
      return { ok: true, checked: typeof c.checked === "boolean" ? c.checked : aria === "true" };
    }
    case "scroll": {
      if (arg.selector) {
        const el = pick(arg.selector);
        if (!el) return { why: "it is not on the page" };
        el.scrollIntoView({ block: "center", behavior: "instant" });
        el.scrollBy(arg.x, arg.y);
      } else scrollBy({ left: arg.x, top: arg.y, behavior: "instant" });
      return { ok: true };
    }
    case "read": {
      const e = arg.extract;
      const text = e === "html" ? (document.doctype ? "<!DOCTYPE " + document.doctype.name + ">" : "") + document.documentElement.outerHTML
        : e === "text" ? (document.body ? document.body.innerText : document.documentElement?.textContent || "") : find(e).map((el) => el.innerText ?? el.textContent).join("\n");
      const inside = query(document, "iframe").filter((f) => /^https?:/.test(f.src) && f.offsetWidth > 60 && f.offsetHeight > 40 && visible(f)).map((f) => f.src.slice(0, 300)).slice(0, 5);
      return { text: text.slice(0, arg.max), title: document.title, url: location.href, inside };
    }
    case "amount": // changes when the page writes something
      return { amount: (document.body ? document.body.innerText.length : 0) + document.getElementsByTagName("*").length };
    case "size": {
      const d = document.documentElement, b = document.body;
      return { width: Math.max(d.scrollWidth, innerWidth), height: Math.max(d.scrollHeight, b ? b.scrollHeight : 0, innerHeight) };
    }
    case "snapshot": {
      const css = (s) => CSS.escape(s);
      const path = (el) => {
        const root = el.getRootNode(), only = (s) => { try { const q = query(document, s); return q.length === 1 && q[0] === el; } catch { return false; } };
        if (el.id && only("#" + css(el.id))) return "#" + css(el.id);
        const parts = [];
        for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
          let part = n.tagName.toLowerCase();
          if (n !== el && n.id) { parts.unshift("#" + css(n.id)); if (only(parts.join(" > "))) break; parts.shift(); }
          const same = n.parentNode ? [...n.parentNode.children].filter((c) => c.tagName === n.tagName) : [];
          if (same.length > 1) part += `:nth-of-type(${same.indexOf(n) + 1})`;
          parts.unshift(part);
          if (only(parts.join(" > "))) break;
        }
        return parts.join(" > ");
      };
      const out = [];
      for (const el of query(document, "a[href],button,input,textarea,select,summary,[role],[aria-label],[contenteditable='true'],[onclick]")) {
        if (out.length >= arg.max) break;
        if (!visible(el) || el.type === "hidden") continue;
        const row = { ref: "e" + (out.length + 1), role: roleOf(el), name: nameOf(el), selector: path(el), tag: el.tagName.toLowerCase(), disabled: off(el) };
        if (el.type !== "password" && /^(textbox|combobox)$/.test(row.role) && el.value) row.value = String(el.selectedOptions ? norm(el.selectedOptions[0]?.label) : el.value).slice(0, 160);
        if (typeof el.checked === "boolean" && /^(checkbox|radio)$/.test(row.role)) row.checked = el.checked;
        out.push(row);
      }
      return out;
    }
  }
  throw new Error("unknown op " + op);
}
