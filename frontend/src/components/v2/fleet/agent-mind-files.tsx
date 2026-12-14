// The Mind tab's file panel — where this agent's work lives, and what is in
// each of its private skill bundles.
//
// WHY THIS EXISTS
//
// V2-3e-7e moves the AgentDetail Mind tab up into the V2 layer, one list at a
// time. This is the third: what `features/agents/components/agentdetail/
// FilesTab.tsx` drew. It differs from the other two in two ways that are the
// reason it is not simply another windowed list: it has no write and no window,
// and it keeps ONE read of its own — `/api/skill/files`, fired per bundle, only
// when the operator opens that row.
//
// WHY THE READ STAYS HERE
//
// The shell owns the agent's feeds so a tab badge and the list under it cannot
// be two answers. A bundle's file list is not one of those feeds: it is fetched
// on expand, for the one bundle that was expanded, and folding it into the shell
// would mean reading every bundle's files for every agent on every tab.
//
// WHAT DID NOT CHANGE
//
// Every word, the `{ id }` parameter of the files read, the expand/collapse
// behaviour, and the three states of an expanded row: paths, "no bundled files",
// or the read's own error text — never an empty list standing in for a failure.
import { useEffect, useState } from "react";
import { ChevronRight, FolderOpen } from "lucide-react";
import { getJSON } from "@/app/api";
import { cn } from "@/app/utils";
import { ErrorState, LoadingState } from "@/components/ui/v2/page";
import { DetailRow } from "@/components/ui/v2/rows";
import { type SkillLite } from "@/lib/agentdetail";

export function MindFiles({ workdir, skills }: { workdir?: string; skills: SkillLite[] | null }) {
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-block">
      <DetailRow
        label="workdir"
        value={
          workdir ? (
            <span className="font-mono">{workdir}</span>
          ) : (
            "(workspace root — no dedicated subdir)"
          )
        }
      />
      <div>
        <div className="mb-field-gap text-xs uppercase tracking-normal text-ink-muted">
          skill bundle files
        </div>
        {!skills ? (
          <LoadingState label="skills" />
        ) : skills.length === 0 ? (
          <div className="text-[11px] text-ink-muted">
            this agent owns no private skill bundles
          </div>
        ) : (
          <ul className="flex flex-col gap-row-gap">
            {skills.map((s) => (
              <li
                key={s.id}
                className="rounded-control border border-line-subtle bg-surface-raised p-inline"
              >
                <button
                  type="button"
                  aria-expanded={openId === s.id}
                  onClick={() => setOpenId(openId === s.id ? null : (s.id ?? null))}
                  className="flex w-full items-center gap-row-gap text-left text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                >
                  <FolderOpen className="size-3.5 text-ink-muted" aria-hidden />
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
      </div>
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
    return <div className="mt-field-gap pl-5 text-[11px] text-ink-muted">no bundled files</div>;
  return (
    <ul className="mt-field-gap flex flex-col gap-field-gap pl-5">
      {files.map((f, i) => (
        <li key={i} className="flex items-center gap-row-gap font-mono text-xs text-ink-muted">
          <span className="truncate">{f}</span>
        </li>
      ))}
    </ul>
  );
}
