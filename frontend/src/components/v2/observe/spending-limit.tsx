// The daily spending limit: what is left of it, and the one place to change it.
import * as React from "react";
import { postAction } from "@/app/api";
import type { ResponseOf } from "@/app/api/types.generated";
import { money } from "@/app/format";
import { useUI } from "@/components/feedback";
import { Button } from "@/components/ui/v2/button";
import { Field, Form } from "@/components/ui/v2/field";
import { Input } from "@/components/ui/v2/input";
import type { StatTone } from "@/components/ui/v2/tiles";
import { usdToMc } from "@/lib/agentshared";

type Budget = ResponseOf<"/api/budget">;

/** dollars prints a limit the way it was typed: "$20", "$1.50". */
function dollars(mc: number): string {
  const v = mc / 1e9;
  if (v > 0 && v < 0.01) return money(mc);
  return `$${Number.isInteger(v) ? v : v.toFixed(2)}`;
}

/** What was spent. Under a cent the exact amount is the only one that says anything. */
export function spentText(mc: number): string {
  if (mc <= 0) return "$0";
  return mc >= 1e7 ? `$${(mc / 1e9).toFixed(2)}` : money(mc);
}

/** The tone of the spend tile: a warning from 80 %, where the daemon warns too. */
export function spendTone(b: Budget | null): StatTone {
  if (!b || b.ceiling_mc <= 0) return "muted";
  if (b.spent_mc >= b.ceiling_mc) return "bad";
  return b.spent_mc >= b.ceiling_mc * 0.8 ? "warn" : "muted";
}

/** When the day ends for the limit. It ends at midnight UTC, shown in local time. */
function resetTime(utcDate: string): string {
  const start = Date.parse(`${utcDate}T00:00:00Z`);
  return Number.isNaN(start) ? "midnight UTC" : new Date(start + 24 * 60 * 60 * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/** The line under the spend tile. */
export function spendSub(b: Budget | null): string {
  if (!b) return "";
  if (b.ceiling_mc <= 0) return "no daily limit";
  const over = b.spent_mc >= b.ceiling_mc ? "limit reached, " : "";
  return `${over}of ${dollars(b.ceiling_mc)} · starts over at ${resetTime(b.utc_date)}`;
}

export function SpendingLimit({ budget, onChange }: { budget: Budget | null; onChange: () => void }) {
  const { toast, confirm } = useUI();
  const [text, setText] = React.useState("");
  const [error, setError] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  if (!budget) return null;
  const limited = budget.ceiling_mc > 0;

  async function save(mc: number) {
    setSaving(true);
    try {
      const after = await postAction("/api/budget/set", { ceiling_mc: String(mc) });
      setText("");
      setError("");
      const now = mc > 0 ? `The daily limit is ${dollars(mc)}.` : "There is no daily limit.";
      toast(after.note ? `${now} ${after.note}` : now, "success");
      onChange();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  function submit() {
    // Neither blank nor 0 may lift the limit by accident: that has its own button.
    const mc = usdToMc(text);
    if (!mc) {
      setError("Enter an amount above 0, such as 20 or 1.50.");
      return;
    }
    void save(mc);
  }

  async function lift() {
    const ok = await confirm({
      title: "Remove the daily limit?",
      message: "Agents can then spend without a daily limit. Limits of single agents stay.",
      confirmLabel: "Remove limit",
      danger: true,
    });
    if (ok) void save(0);
  }

  return (
    <section className="rounded-xl border border-line-subtle bg-surface-raised p-inline">
      <h2 className="text-lg font-semibold text-ink-primary">Spending limit</h2>
      <p className="mt-field-gap text-sm text-ink-primary">
        {limited ? `${dollars(budget.ceiling_mc)} a day` : "No daily limit"}
      </p>
      <p className="mt-field-gap text-xs text-ink-muted">
        {limited
          ? "Agents stop when it is reached. The console warns at 80 %."
          : "Agents can spend without a daily limit."}
      </p>
      <Form onSubmit={submit} className="mt-row-gap flex flex-col gap-field-gap">
        <Field id="daily-limit" label="New limit per day, in dollars" error={error || undefined}>
          <Input
            inputMode="decimal"
            placeholder={limited ? String(budget.ceiling_mc / 1e9) : "20"}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setError("");
            }}
          />
        </Field>
        <div className="flex flex-wrap gap-field-gap">
          <Button type="submit" size="sm" variant="primary" disabled={saving}>
            Save limit
          </Button>
          {limited && (
            <Button size="sm" variant="ghost" disabled={saving} onClick={() => void lift()}>
              Remove limit
            </Button>
          )}
        </div>
      </Form>
    </section>
  );
}
