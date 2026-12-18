// Stage 5 decision model: a versioned JSON question tree + one pure function that picks the next question.
// WHY rules and not an LLM for branching: a rule is auditable, testable and can never "hallucinate" a
// contradiction (e.g. asking a student who said "no exam" which exam they're preparing for).
import { z } from "zod";

// ---------- schema ----------
// A condition looks at ONE earlier answer, or combines conditions with all/any.
export type Cond =
  | { q: string; op: "eq" | "neq" | "in" | "includes"; value: unknown }
  | { all: Cond[] }
  | { any: Cond[] };

const LeafCond = z.object({
  q: z.string().min(1),
  op: z.enum(["eq", "neq", "in", "includes"]),
  value: z.unknown(),
});
export const CondSchema: z.ZodType<Cond> = z.lazy(() =>
  z.union([LeafCond, z.object({ all: z.array(CondSchema) }), z.object({ any: z.array(CondSchema) })]),
) as z.ZodType<Cond>;

export const OptionSchema = z.object({ value: z.string().min(1), label: z.string().min(1) });
export const QuestionSchema = z.object({
  id: z.string().min(1),
  prompt: z.string().min(1),
  help: z.string().optional(),
  type: z.enum(["single", "multi", "text", "scale"]),
  options: z.array(OptionSchema).optional(),
  showIf: CondSchema.nullable().optional(),
  sets: z.record(z.string(), z.string()).optional(), // e.g. { track: "answer" }: a tag for the mentor brief
});
export const TreeSchema = z.object({ questions: z.array(QuestionSchema).min(1) });

export type Question = z.infer<typeof QuestionSchema>;
export type Tree = z.infer<typeof TreeSchema>;
export type Answers = Record<string, unknown>; // questionId -> answer (string | string[] | number)

// ---------- validation (run on every save, so a broken tree can never be published) ----------
// Returns plain-English errors; empty array = valid.
export function validateTree(input: unknown): string[] {
  const parsed = TreeSchema.safeParse(input);
  if (!parsed.success) {
    return parsed.error.issues.map((i) => `${i.path.join(".") || "tree"}: ${i.message}`);
  }
  const errors: string[] = [];
  const seen = new Map<string, number>(); // id -> position
  parsed.data.questions.forEach((q, idx) => {
    if (seen.has(q.id)) errors.push(`Duplicate question id "${q.id}"`);
    // choice questions need at least one option; text/scale must not pretend to have them
    if ((q.type === "single" || q.type === "multi") && !(q.options && q.options.length > 0)) {
      errors.push(`Question "${q.id}" is ${q.type}-choice but has no options`);
    }
    if (q.options) {
      const vals = new Set<string>();
      for (const o of q.options) {
        if (vals.has(o.value)) errors.push(`Question "${q.id}" has the option "${o.value}" twice`);
        vals.add(o.value);
      }
    }
    // FORWARD-ONLY rule: a condition may only look at questions that come EARLIER.
    // That makes cycles impossible and means every path is evaluable top-to-bottom.
    for (const ref of condRefs(q.showIf ?? null)) {
      if (ref === q.id) errors.push(`Question "${q.id}" depends on itself`);
      else if (!parsed.data.questions.some((x) => x.id === ref)) errors.push(`Question "${q.id}" depends on unknown question "${ref}"`);
      else if (!seen.has(ref)) errors.push(`Question "${q.id}" depends on "${ref}", which comes later (conditions may only use earlier questions)`);
    }
    if (!seen.has(q.id)) seen.set(q.id, idx);
  });
  return errors;
}

function condRefs(c: Cond | null): string[] {
  if (!c) return [];
  if ("all" in c) return c.all.flatMap(condRefs);
  if ("any" in c) return c.any.flatMap(condRefs);
  return [c.q];
}

// ---------- evaluation ----------
// A condition on a question that was never answered (because it was hidden) is false: hidden branches stay hidden.
export function evalCond(c: Cond | null | undefined, answers: Answers): boolean {
  if (!c) return true;
  if ("all" in c) return c.all.every((x) => evalCond(x, answers));
  if ("any" in c) return c.any.some((x) => evalCond(x, answers));
  if (!(c.q in answers)) return false;
  const a = answers[c.q];
  switch (c.op) {
    case "eq": return a === c.value;
    case "neq": return a !== c.value;
    case "in": return Array.isArray(c.value) && c.value.includes(a);
    case "includes": return Array.isArray(a) && a.includes(c.value); // for multi-select answers
  }
}

// THE decision model: the first question, in order, that is unanswered and whose showIf is true. Pure + deterministic.
export function nextQuestion(tree: Tree, answers: Answers): Question | null {
  for (const q of tree.questions) {
    if (q.id in answers) continue;
    if (evalCond(q.showIf, answers)) return q;
  }
  return null;
}

// How many questions THIS student will see given what they've said so far (for the progress bar).
// Unanswered questions whose conditions depend on still-unanswered questions are counted optimistically as hidden.
export function progress(tree: Tree, answers: Answers): { answered: number; total: number } {
  const answered = tree.questions.filter((q) => q.id in answers).length;
  const remaining = tree.questions.filter((q) => !(q.id in answers) && evalCond(q.showIf, answers)).length;
  return { answered, total: answered + remaining };
}

// Checks an answer has the right shape for the question type. Returns an error string or null.
export function checkAnswer(q: Question, answer: unknown): string | null {
  const values = new Set((q.options ?? []).map((o) => o.value));
  switch (q.type) {
    case "single":
      return typeof answer === "string" && values.has(answer) ? null : "Pick one of the options";
    case "multi":
      return Array.isArray(answer) && answer.length > 0 && answer.every((a) => typeof a === "string" && values.has(a))
        ? null : "Pick at least one of the options";
    case "text":
      return typeof answer === "string" && answer.trim().length > 0 && answer.length <= 1000 ? null : "Write a short answer (max 1000 characters)";
    case "scale":
      return typeof answer === "number" && Number.isInteger(answer) && answer >= 1 && answer <= 5 ? null : "Pick a number from 1 to 5";
  }
}

// Public shape sent to the app: no showIf/sets (the app never needs the branching rules).
export function publicQuestion(q: Question) {
  return { id: q.id, prompt: q.prompt, help: q.help, type: q.type, options: q.options };
}

// ---------- where an LLM would help (and where it deliberately does not) ----------
export const explain = `
Stage 5 decision model
- Branching is RULES: a versioned JSON tree; nextQuestion(tree, answers) = first unanswered question whose showIf is true.
- Conditions may only reference EARLIER questions (validated on save), so cycles and contradictions are impossible by construction.
- The server re-checks every answer: only the current eligible question can be answered (else 409), so a buggy app can't skip rules.
- Students stay pinned to the tree version they started on; editing the tree publishes a new version.

Where an LLM would help (low risk, a human stays in the loop):
- Summarise the free-text answers ("what do you want from a mentor") into a one-paragraph brief for the mentor/CRO.
- Draft the first mentor note to the student, for a human to approve before sending.
- Tag free text into existing interest categories, with a confidence; low confidence goes to a human.
- Suggest new questions/branches for an admin to review.

Where it deliberately does NOT go: which question comes next, anything shown directly to an 11-16-year-old,
stage changes, reminders, escalations. Those must be deterministic and auditable.
`.trim();
