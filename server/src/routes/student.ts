// Student app API (Stage 5 onboarding + Stage 6 study log). Auth: `Authorization: Bearer <sessionToken>`,
// issued by POST /api/student/login (routes/public.ts). We store only sha256(token), so a DB leak can't log anyone in.
import { Hono } from "hono";
import { sql } from "../db";
import { hashToken, markOnboarded, clock } from "../engine";
import { TreeSchema, nextQuestion, progress, checkAnswer, publicQuestion, type Answers, type Tree } from "../stage5/tree";
import { istDate } from "../stage6"; // importing stage6 also registers its tick hook

type Session = { enrollmentId: string; studentId: string; studentName: string; stage: string };
type Env = { Variables: { session: Session } };

export const studentRoutes = new Hono<Env>();

// Every /api/student/* route except login (owned by public.ts) needs a valid session.
studentRoutes.use("/api/student/*", async (c, next) => {
  if (c.req.path === "/api/student/login") return next();
  const auth = c.req.header("Authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) return c.json({ error: "Not signed in" }, 401);
  const [s] = await sql<Session[]>`
    SELECT e.id AS "enrollmentId", st.id AS "studentId", st.name AS "studentName", e.stage
    FROM link_tokens t JOIN enrollments e ON e.id = t.enrollment_id JOIN students st ON st.id = e.student_id
    WHERE t.token_hash = ${hashToken(token)} AND t.purpose = 'student_session'
      AND t.revoked_at IS NULL AND t.expires_at > app_now()`;
  if (!s) return c.json({ error: "Session expired. Please sign in again." }, 401);
  c.set("session", s);
  await next();
});

studentRoutes.get("/api/student/me", (c) => {
  const s = c.get("session");
  return c.json({ firstName: s.studentName.split(" ")[0], stage: s.stage, onboardingDone: s.stage === "ACTIVE" });
});

// Loads the student's PINNED tree version (pinning on first view, so publishing a new tree mid-way never
// changes the questions under a student who already started) plus their answers.
async function loadState(tx: typeof sql, enrollmentId: string) {
  await tx`UPDATE enrollments SET tree_version = (SELECT max(version) FROM question_trees WHERE status = 'published')
           WHERE id = ${enrollmentId} AND tree_version IS NULL`;
  const [row] = await tx<{ tree: unknown; version: number; stage: string }[]>`
    SELECT q.tree, q.version, e.stage FROM enrollments e JOIN question_trees q ON q.version = e.tree_version
    WHERE e.id = ${enrollmentId} FOR UPDATE OF e`; // row lock: two quick taps can't both answer the same question
  if (!row) throw new Error("No published question tree");
  const tree: Tree = TreeSchema.parse(row.tree);
  const rows = await tx<{ question_id: string; answer: unknown }[]>`
    SELECT question_id, answer FROM onboarding_answers WHERE enrollment_id = ${enrollmentId}`;
  const answers: Answers = Object.fromEntries(rows.map((r) => [r.question_id, r.answer]));
  return { tree, version: row.version, stage: row.stage, answers };
}

function view(tree: Tree, answers: Answers) {
  const q = nextQuestion(tree, answers);
  return {
    done: q === null,
    question: q ? publicQuestion(q) : undefined,
    progress: progress(tree, answers),
    // in tree order, so the app can show "your answers so far"
    answered: tree.questions.filter((x) => x.id in answers).map((x) => ({ questionId: x.id, prompt: x.prompt, answer: answers[x.id] })),
  };
}

studentRoutes.get("/api/student/onboarding", async (c) => {
  const { enrollmentId } = c.get("session");
  const out = await sql.begin(async (tx) => {
    const st = await loadState(tx as unknown as typeof sql, enrollmentId);
    const v = view(st.tree, st.answers);
    // Edge case: everything already answered but not yet ACTIVE (e.g. a crash between the answer and the move). Heal it.
    if (v.done && st.stage === "IN_APP_ONBOARDING") await markOnboarded(tx, enrollmentId);
    return v;
  });
  return c.json(out);
});

studentRoutes.post("/api/student/onboarding/answer", async (c) => {
  const { enrollmentId } = c.get("session");
  const body = (await c.req.json().catch(() => null)) as { questionId?: string; answer?: unknown } | null;
  if (!body?.questionId) return c.json({ error: "questionId is required" }, 400);

  const result = await sql.begin(async (tx) => {
    const st = await loadState(tx as unknown as typeof sql, enrollmentId);
    const current = nextQuestion(st.tree, st.answers);
    // The server re-runs the decision model: only the CURRENT eligible question may be answered.
    // A hidden question (e.g. "which exam" after saying no exam) or a stale/duplicate submit gets a 409.
    if (!current || current.id !== body.questionId) {
      return { status: 409 as const, json: { error: "That question isn't the current one", ...view(st.tree, st.answers) } };
    }
    const err = checkAnswer(current, body.answer);
    if (err) return { status: 400 as const, json: { error: err } };

    await tx`INSERT INTO onboarding_answers (enrollment_id, tree_version, question_id, answer)
             VALUES (${enrollmentId}, ${st.version}, ${current.id}, ${tx.json(body.answer as never)})`;
    const answers = { ...st.answers, [current.id]: body.answer };
    const v = view(st.tree, answers);
    // Last answer → IN_APP_ONBOARDING → ACTIVE, in the same transaction as the answer (all or nothing).
    if (v.done && st.stage === "IN_APP_ONBOARDING") await markOnboarded(tx, enrollmentId);
    return { status: 200 as const, json: v };
  });
  return c.json(result.json, result.status);
});

// Stage 6: the student logs today's study. Keyed by the IST calendar day of the BUSINESS clock (so fast-forward works).
studentRoutes.post("/api/student/study-log", async (c) => {
  const { enrollmentId, studentId } = c.get("session");
  const body = (await c.req.json().catch(() => ({}))) as { note?: string };
  const note = typeof body.note === "string" ? body.note.slice(0, 500) : null;
  const date = istDate(await clock.now());
  await sql.begin(async (tx) => {
    await tx`INSERT INTO study_logs (student_id, log_date, note) VALUES (${studentId}, ${date}::date, ${note})
             ON CONFLICT (student_id, log_date) DO UPDATE SET note = coalesce(EXCLUDED.note, study_logs.note)`;
    await tx`INSERT INTO enrollment_events (enrollment_id, type, actor, reason, payload)
             VALUES (${enrollmentId}, 'study_logged', 'student', ${"Logged study for " + date}, ${tx.json({ date })})`;
  });
  return c.json({ ok: true });
});
