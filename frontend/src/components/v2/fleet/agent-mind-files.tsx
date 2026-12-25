// Where the agent works, and the files that came with each of its skills. A skill's files are
// read only when its row is opened.
import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { getJSON } from "@/app/api";
import { cn } from "@/app/utils";
import { ErrorState, LoadingState, Section } from "@/components/ui/v2/page";
import { Facts } from "@/components/v2/fleet/parts";
import { type SkillLite } from "@/lib/agentdetail";

export function MindFiles({ workdir, skills }: { workdir?: string; skills: SkillLite[] | null }) {
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-block">
      <Facts rows={[["Work folder", workdir ? <code className="font-mono text-xs">{workdir}</code> : "The shared workspace"]]} />
      <Section title="Files of its skills">
        {!skills ? (
          <LoadingState label="skills" />
        ) : skills.length === 0 ? (
          <p className="text-sm text-ink-muted">It has no skills of its own.</p>
        ) : (
          <ul className="divide-y divide-line-subtle">
            {skills.map((s) => (
              <li key={s.id} className="py-field-gap">
                <button
                  type="button"
                  aria-expanded={openId === s.id}
                  onClick={() => setOpenId(openId === s.id ? null : (s.id ?? null))}
                  className="flex w-full items-center gap-row-gap rounded-lg py-1 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                >
                  <span className="font-medium text-ink-primary">{s.name}</span>
                  <ChevronRight
                    className={cn(
                      "ml-auto size-3.5 text-ink-muted transition-transform",
                      openId === s.id && "rotate-90",
                    )}
                    aria-hidden
                  />
                </button>
                {openId === s.id && s.id && <SkillFiles id={s.id} />}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

function SkillFiles({ id }: { id: string }) {
  // The daemon answers /api/skill/files with the bundled file PATHS, one
  // string per file — not objects. The panel rendered `f.path` of an object
  // that never arrived, so every row read as a blank line.
  const [files, setFiles] = useState<string[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    getJSON("/api/skill/files", { id })
      .then((d) => alive && setFiles(d.files || []))
      .catch((e) => alive && setErr((e as Error).message));
    return () => {
      alive = false;
    };
  }, [id]);
  if (err) return <ErrorState message={err} />;
  if (!files) return <LoadingState label="bundle files" />;
  if (files.length === 0)
    return <p className="mt-field-gap text-sm text-ink-muted">This skill came without files.</p>;
  return (
    <ul className="mt-field-gap flex flex-col gap-field-gap ">
      {files.map((f, i) => (
        <li key={i} className="flex items-center gap-row-gap font-mono text-xs text-ink-muted">
          <span className="min-w-0 break-all">{f}</span>
        </li>
      ))}
    </ul>
  );
}
