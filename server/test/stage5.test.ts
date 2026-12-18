// Stage 5 tests: pure functions only, no DB. They prove branching can't contradict itself.
import { test, expect } from "bun:test";
import { validateTree, nextQuestion, progress, checkAnswer, type Answers, type Tree } from "../src/stage5/tree";
import { defaultTree } from "../src/stage5/defaultTree";

test("the seeded tree is valid", () => {
  expect(validateTree(defaultTree)).toEqual([]);
});

test("validateTree catches duplicate ids, unknown refs, forward refs, self refs, empty options", () => {
  const bad = {
    questions: [
      { id: "a", prompt: "A?", type: "single", options: [{ value: "x", label: "X" }], showIf: { q: "b", op: "eq", value: "y" } }, // forward ref
      { id: "b", prompt: "B?", type: "single", options: [] },                                                                     // empty options
      { id: "b", prompt: "B again", type: "text" },                                                                               // duplicate
      { id: "c", prompt: "C?", type: "text", showIf: { q: "ghost", op: "eq", value: 1 } },                                        // unknown
      { id: "d", prompt: "D?", type: "text", showIf: { q: "d", op: "eq", value: 1 } },                                            // self
    ],
  };
  const errs = validateTree(bad).join("\n");
  expect(errs).toContain('depends on "b", which comes later');
  expect(errs).toContain('"b" is single-choice but has no options');
  expect(errs).toContain('Duplicate question id "b"');
  expect(errs).toContain('unknown question "ghost"');
  expect(errs).toContain('"d" depends on itself');
  expect(validateTree({ questions: "nope" }).length).toBeGreaterThan(0);
});

// Walk the tree like a student would, picking answers with a seeded "random" chooser, and record what was shown.
function walk(tree: Tree, choose: (qId: string, opts: string[], type: string) => unknown): { shown: string[]; answers: Answers } {
  const answers: Answers = {};
  const shown: string[] = [];
  for (let q = nextQuestion(tree, answers); q; q = nextQuestion(tree, answers)) {
    shown.push(q.id);
    const a = choose(q.id, (q.options ?? []).map((o) => o.value), q.type);
    expect(checkAnswer(q, a)).toBeNull();
    answers[q.id] = a;
  }
  return { shown, answers };
}

function rng(seed: number) {
  return () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
}

test("said NO exam → never sees exam questions (500 random paths)", () => {
  for (let s = 1; s <= 500; s++) {
    const r = rng(s);
    const { shown } = walk(defaultTree, (id, opts, type) => {
      if (id === "exam_prep") return "no";
      if (type === "multi") return opts.filter(() => r() < 0.4).concat(opts[0]!).filter((v, i, a) => a.indexOf(v) === i);
      if (type === "scale") return 1 + Math.floor(r() * 5);
      if (type === "text") return "something";
      return opts[Math.floor(r() * opts.length)];
    });
    expect(shown).not.toContain("which_exam");
    expect(shown).not.toContain("exam_year");
  }
});

test("over many random paths: no question is shown twice, and every shown question's condition held", () => {
  for (let s = 1; s <= 500; s++) {
    const r = rng(s * 7);
    const { shown, answers } = walk(defaultTree, (_id, opts, type) => {
      if (type === "multi") return [opts[Math.floor(r() * opts.length)]!];
      if (type === "scale") return 1 + Math.floor(r() * 5);
      if (type === "text") return "idea";
      return opts[Math.floor(r() * opts.length)];
    });
    expect(new Set(shown).size).toBe(shown.length);
    // hidden-branch questions only when their trigger was chosen
    if (shown.includes("business_stage")) expect(answers.interests).toContain("entrepreneurship");
    if (!(answers.interests as string[]).includes("sports")) expect(shown).not.toContain("sport");
    if (shown.includes("study_struggle")) expect([1, 2]).toContain(answers.study_hours as number);
    // progress ends exactly complete
    const p = progress(defaultTree, answers);
    expect(p.answered).toBe(p.total);
  }
});

test("said YES exam → sees which exam and when, in order", () => {
  const { shown } = walk(defaultTree, (id, opts, type) =>
    id === "exam_prep" ? "yes" : type === "multi" ? ["science"] : type === "scale" ? 4 : type === "text" ? "x" : opts[0]);
  expect(shown.slice(0, 4)).toEqual(["grade", "exam_prep", "which_exam", "exam_year"]);
  expect(shown).not.toContain("business_stage");
});

test("checkAnswer rejects wrong shapes", () => {
  const q = defaultTree.questions.find((q) => q.id === "exam_prep")!;
  expect(checkAnswer(q, "maybe")).not.toBeNull();
  expect(checkAnswer(defaultTree.questions.find((q) => q.id === "study_hours")!, 9)).not.toBeNull();
});
