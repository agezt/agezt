import type { AgentEvent } from "@/app/events";
import type {
  CouncilAskResponseMembersItem,
  CouncilAskResponseOpinionsItem,
} from "@/app/api/types.generated";


// Council live model (M987). The backend emits a stream of council.* events as a
// deliberation unfolds — convened → each member starts its turn → each opinion
// lands → consensus. This module folds that stream into a CouncilRun so the Web
// UI can watch the whole path to the verdict live, and rebuild it after a
// navigation away (the events keep flowing into a module-level store). All folds
// are pure (time passed in) so they're unit-testable without a live daemon.
//
// WHY THE RULES LIVE HERE (V2-3d-4)
//
// They used to live in `features/council/lib/council.ts`, which the V2 layer may
// not import at all (src/boundaries.test.ts, R2) — so a V2 Council surface could
// not have reused a single one of them. They moved up here, and BOTH surfaces
// read the same copy: the legacy page and `components/v2/govern/council.tsx`.
//
// The rules that are shared beyond the fold are the ones a second implementation
// would get wrong:
//
//   - `councilSeatTone` — what a seat's state MEANS, as a tone rather than a hue.
//     The legacy node painted each seat a raw `oklch()` hue (250 + i*47) that no
//     theme could change and no rule could explain, while the ring beside it
//     already said the same thing in words.
//   - `councilMonogram` — the two letters a seat is known by.
//   - `councilSeatsValid` — the one refusal to save a membership: every seat must
//     name a model, because the daemon refuses a member without one.
//   - `councilPastRow` — what one journaled convening says about itself. The
//     legacy strip and the V2 table both print it, so the two cannot disagree
//     about what "2 seats · 2r" counts.
//   - `councilRoundsSentence` — what a round count MEANS. `rounds` is the
//     deliberation ON TOP of the opening round, which the legacy page said in a
//     tooltip and nowhere else.
//   - `COUNCIL_ROUND_CHOICES` — the counts a surface may offer. The daemon
//     rewrites `rounds <= 0` to its default of one, so `0` is not a choice the
//     console can make; one list, so neither surface can offer it again.


export type CouncilSeat = {
  seat: CouncilAskResponseMembersItem["seat"];
  model: CouncilAskResponseMembersItem["model"];};

export type CouncilOpinion = {
  seat: CouncilAskResponseOpinionsItem["seat"];
  model: CouncilAskResponseOpinionsItem["model"];
  round: CouncilAskResponseOpinionsItem["round"];
  text: CouncilAskResponseOpinionsItem["text"];
  error?: CouncilAskResponseOpinionsItem["error"];};

type CouncilPhase = "convening" | "deliberating" | "done";

export interface CouncilRun {
  corr: string;
  question: string;
  seats: CouncilSeat[];
  rounds: number; // deliberation rounds on top of the opening round (round 0)
  opinions: CouncilOpinion[];
  // Seats currently mid-turn, keyed as `${seat}#${round}` → {seat, round}. Drives
  // the "thinking now" pulse on a seat node.
  thinking: Record<string, { seat: string; round: number }>;
  consensus?: string;
  dissent?: string;
  // Grounding (current date + shared web research brief) the panel convened with.
  // asOf is YYYY-MM-DD; brief is the rendered research-brief text (empty when web
  // search is off or returned nothing).
  asOf?: string;
  brief?: string;
  phase: CouncilPhase;
  startedMs: number;
  updatedMs: number;
  done: boolean;
}

export function newCouncilRun(corr: string, nowMs: number, seed?: Partial<CouncilRun>): CouncilRun {
  return {
    corr,
    question: "",
    seats: [],
    rounds: 0,
    opinions: [],
    thinking: {},
    phase: "convening",
    startedMs: nowMs,
    updatedMs: nowMs,
    done: false,
    ...seed,
  };
}

const thinkingKey = (seat: string, round: number) => `${seat}#${round}`;

// isCouncilEvent is the ONE rule for "this firehose event belongs to a council".
// The live ingest, the replay and the fold all draw it: three copies of the
// prefix test would be three rules, and a foreign event could reach the reducer
// through one of them and not another. The reducer's own `default` makes a
// foreign event harmless, so this predicate is not about the answer — it is
// about never handing the firehose's noise to the reducer at all.
export function isCouncilEvent(e: AgentEvent): boolean {
  return !!e.kind && e.kind.startsWith("council.");
}

// foldCouncilEvent folds one council.* event into the run, returning a new run
// (or the same reference if the event isn't relevant). Unknown council kinds are
// ignored so adding event kinds later never throws here.
export function foldCouncilEvent(run: CouncilRun, e: AgentEvent, nowMs: number): CouncilRun {
  if (!isCouncilEvent(e)) return run;
  const p = (e.payload || {}) as Record<string, unknown>;
  switch (e.kind) {
    case "council.convened": {
      const seats = parseSeats(p);
      return {
        ...run,
        question: typeof p.question === "string" ? p.question : run.question,
        seats: seats.length ? seats : run.seats,
        rounds: typeof p.rounds === "number" ? p.rounds : run.rounds,
        phase: "deliberating",
        updatedMs: nowMs,
      };
    }
    case "council.brief": {
      // The dated web research brief that grounds the panel, landing just after
      // convened and before the first turn. Show it so the operator sees what
      // evidence the council was given.
      return {
        ...run,
        asOf: typeof p.as_of === "string" ? p.as_of : run.asOf,
        brief: typeof p.text === "string" ? p.text : run.brief,
        updatedMs: nowMs,
      };
    }
    case "council.member.started": {
      const seat = String(p.seat ?? "");
      const round = Number(p.round ?? 0);
      if (!seat) return run;
      return {
        ...run,
        phase: run.phase === "convening" ? "deliberating" : run.phase,
        thinking: { ...run.thinking, [thinkingKey(seat, round)]: { seat, round } },
        updatedMs: nowMs,
      };
    }
    case "council.opinion": {
      const seat = String(p.seat ?? "");
      const round = Number(p.round ?? 0);
      if (!seat) return run;
      const thinking = { ...run.thinking };
      delete thinking[thinkingKey(seat, round)];
      const op: CouncilOpinion = {
        seat,
        model: String(p.model ?? ""),
        round,
        text: typeof p.text === "string" ? p.text : "",
        error: typeof p.error_text === "string" && p.error_text ? p.error_text : undefined,
      };
      // De-dupe: replace any existing opinion for the same seat+round (an event
      // could be re-delivered) rather than appending a duplicate.
      const opinions = run.opinions.filter((o) => !(o.seat === seat && o.round === round));
      opinions.push(op);
      return { ...run, thinking, opinions, updatedMs: nowMs };
    }
    case "council.consensus": {
      return {
        ...run,
        consensus: typeof p.consensus === "string" ? p.consensus : run.consensus,
        dissent: typeof p.dissent === "string" && p.dissent ? p.dissent : run.dissent,
        thinking: {},
        phase: "done",
        done: true,
        updatedMs: nowMs,
      };
    }
    default:
      return run;
  }
}

function parseSeats(p: Record<string, unknown>): CouncilSeat[] {
  const raw = p.seats;
  if (!Array.isArray(raw)) return [];
  return raw
    .map((s) => {
      const o = (s || {}) as Record<string, unknown>;
      return { seat: String(o.seat ?? ""), model: String(o.model ?? "") };
    })
    .filter((s) => s.seat || s.model);
}

// --- derived selectors (pure) ---

export type SeatStatus = "waiting" | "thinking" | "done" | "error";

// seatStatus reports a seat's state in the LATEST active round, for its node in
// the live view: thinking (pulsing), done/error (has an opinion), or waiting.
export function seatStatus(run: CouncilRun, seat: string): SeatStatus {
  const round = currentRound(run);
  if (Object.values(run.thinking).some((t) => t.seat === seat)) return "thinking";
  const op = lastOpinionFor(run, seat);
  if (op && op.round === round) return op.error ? "error" : "done";
  if (run.done) return op?.error ? "error" : op ? "done" : "waiting";
  return op ? "done" : "waiting";
}

export function lastOpinionFor(run: CouncilRun, seat: string): CouncilOpinion | undefined {
  let found: CouncilOpinion | undefined;
  for (const o of run.opinions) if (o.seat === seat) found = o;
  return found;
}

// currentRound is the highest round seen among in-flight turns and landed
// opinions — i.e. how far the deliberation has progressed.
export function currentRound(run: CouncilRun): number {
  let r = 0;
  for (const o of run.opinions) r = Math.max(r, o.round);
  for (const t of Object.values(run.thinking)) r = Math.max(r, t.round);
  return r;
}

export interface RoundGroup {
  round: number;
  opinions: CouncilOpinion[];
}

// opinionsByRound groups landed opinions by round, ascending — the deliberation
// transcript / path to the verdict.
export function opinionsByRound(run: CouncilRun): RoundGroup[] {
  const byRound = new Map<number, CouncilOpinion[]>();
  for (const o of run.opinions) {
    const list = byRound.get(o.round);
    if (list) list.push(o);
    else byRound.set(o.round, [o]);
  }
  return [...byRound.keys()].sort((a, b) => a - b).map((round) => ({ round, opinions: byRound.get(round)! }));
}

// roundLabel names a round for the transcript header.
export function roundLabel(round: number): string {
  return round === 0 ? "Opening positions" : `Deliberation round ${round}`;
}

// progressLabel summarises the live phase for the header line.
export function progressLabel(run: CouncilRun): string {
  if (run.done) return "Verdict reached";
  const thinking = Object.keys(run.thinking).length;
  if (run.phase === "convening") return "Convening the council…";
  if (thinking > 0) {
    const round = currentRound(run);
    return `${roundLabel(round)} — ${thinking} member${thinking === 1 ? "" : "s"} deliberating…`;
  }
  if (run.opinions.length > 0) return "Chair is synthesizing the consensus…";
  return "Deliberating…";
}

// --- the rules both surfaces draw (V2-3d-4) ---

/**
 * What a seat's state MEANS, as a tone.
 *
 * The legacy node drew each seat in a raw `oklch()` hue (`250 + i * 47`) with a
 * ring beside it that said the same thing in words — so the hue was decoration
 * that no theme could change and no rule could explain, and a seat's IDENTITY
 * (which the hue was trying to carry) is already printed under the monogram.
 * The tone is the ring's sentence, kept: muted while waiting, accent while
 * thinking, good when it has spoken, bad when it errored.
 */
export type CouncilSeatTone = "muted" | "accent" | "good" | "bad";

/** The tone one seat's state reads as. */
export function councilSeatTone(status: SeatStatus): CouncilSeatTone {
  switch (status) {
    case "thinking":
      return "accent";
    case "done":
      return "good";
    case "error":
      return "bad";
    default:
      return "muted";
  }
}

/**
 * The two letters a seat is known by — "Elder Alpha" → "EA", "critic" → "C".
 *
 * One function, so the legacy node and the V2 node cannot disagree about what a
 * seat's monogram is; an empty seat name is "" rather than a crash on `w[0]`.
 */
export function councilMonogram(seat: string): string {
  return seat
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

/**
 * Whether a drafted membership may be saved.
 *
 * The daemon refuses a member with no model (`args.members[i].model is
 * required`), so the dialog must not offer to send one. The reason is reported
 * by the caller; this is the one predicate both surfaces ask.
 */
export function councilSeatsValid(seats: readonly CouncilSeat[]): boolean {
  return seats.length > 0 && seats.every((s) => !!s.model.trim());
}

/**
 * What one journaled convening says about itself.
 *
 * Read out of the `council.convened` event's payload, defensively: the journal
 * keeps whatever the daemon wrote, and a payload that lost its question must
 * still produce a row rather than a crash. `seats` is the COUNT — the legacy
 * strip printed the names, and the V2 table prints the number; both read this.
 */
export function councilPastRow(e: AgentEvent): {
  corr: string;
  question: string;
  seats: number;
  rounds: number | null;
} {
  const p = (e.payload || {}) as Record<string, unknown>;
  return {
    corr: e.correlation_id || "",
    question: typeof p.question === "string" ? p.question : "",
    seats: Array.isArray(p.seats) ? p.seats.length : 0,
    rounds: typeof p.rounds === "number" ? p.rounds : null,
  };
}

/**
 * The round counts the console offers.
 *
 * `0` is NOT one of them. `rounds` is the deliberation ON TOP of the opening
 * round, and the daemon replaces any count `<= 0` with its own default of one
 * (`kernel/modules/reasoning/council.go`: `if rounds <= 0 { rounds =
 * councilDefaultRounds }`) — so a "0" control would ask for one thing and run
 * another. Both surfaces render THIS list, so neither can drift back into
 * offering a count the daemon cannot honour.
 */
export const COUNCIL_ROUND_CHOICES = [1, 2, 3, 4, 5] as const;

/**
 * What a round count means, in a sentence.
 *
 * `rounds` is the deliberation ON TOP of the opening round, which always runs.
 * The legacy page said this in a tooltip on a six-button grid and nowhere else;
 * an operator who read a round count as "how many rounds happen" was wrong
 * about what they had asked for.
 *
 * A count the daemon would rewrite is answered with what the daemon DOES, not
 * with a sentence it would break: no surface offers one (see
 * `COUNCIL_ROUND_CHOICES`), but a caller that asks anyway is told the truth.
 */
export function councilRoundsSentence(rounds: number): string {
  if (rounds <= 0) {
    return "The daemon answers 0 with its default: 1 deliberation round after the opening positions.";
  }
  return `${rounds} deliberation round${rounds === 1 ? "" : "s"} after the opening positions.`;
}

