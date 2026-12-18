// Stage 1 -> 2: a payment or trial becomes an enrollment, and the welcome link goes out.
// Everything happens in ONE transaction: student, parent, enrollment, form token and both messages
// commit together or not at all.
import { sql } from "../db";
import { getSettings } from "./settings";
import { enqueueMessage } from "./enqueue";
import { firstActionAt } from "./transition";
import { mintToken, formLink } from "./tokens";
import { logEvent } from "./events";

export type StartEnrollmentInput = {
  source: "payment" | "trial";
  sourceRef: string;               // payment id, or the trial form's requestId
  student: { name: string; grade?: number; phone?: string; email?: string };
  parent: { name: string; phone?: string; email?: string };
  croId?: string;
  actor: string;
};

export async function startEnrollment(input: StartEnrollmentInput): Promise<{ enrollmentId: string; duplicate: boolean }> {
  return sql.begin(async (tx: any) => {
    // Serialize the same source_ref: two copies of one webhook arriving at the same instant wait for
    // each other here, and the second one sees the first's row (layer 2 of idempotency, with the UNIQUE).
    await tx`SELECT pg_advisory_xact_lock(hashtext(${input.source + ":" + input.sourceRef}))`;
    const [existing] = await tx`SELECT id FROM enrollments WHERE source = ${input.source} AND source_ref = ${input.sourceRef}`;
    if (existing) return { enrollmentId: existing.id as string, duplicate: true };

    const s = await getSettings(tx);
    // CRO assignment: round-robin by load = the CRO with the fewest students (ties by name).
    // The lock stops two parallel enrollments from both picking the same "least loaded" CRO.
    await tx`SELECT pg_advisory_xact_lock(hashtext('cro_assignment'))`;
    const [cro] = input.croId
      ? await tx`SELECT id FROM staff WHERE id = ${input.croId}`
      : await tx`
          SELECT st.id FROM staff st
           WHERE st.role = 'cro'
           ORDER BY (SELECT count(*) FROM students x WHERE x.cro_id = st.id), st.name, st.id
           LIMIT 1`;

    const [student] = await tx`
      INSERT INTO students (name, grade, phone, email, cro_id)
      VALUES (${input.student.name}, ${input.student.grade ?? null}, ${input.student.phone ?? null},
              ${input.student.email ?? null}, ${cro?.id ?? null})
      RETURNING id`;
    const [parent] = await tx`
      INSERT INTO parents (student_id, name, phone, email)
      VALUES (${student.id}, ${input.parent.name}, ${input.parent.phone ?? null}, ${input.parent.email ?? null})
      RETURNING id`;
    const next = await firstActionAt(tx, "AWAITING_FORM");
    const [enr] = await tx`
      INSERT INTO enrollments (student_id, source, source_ref, stage, next_action_at)
      VALUES (${student.id}, ${input.source}, ${input.sourceRef}, 'AWAITING_FORM', ${next ? next.toISOString() : null})
      RETURNING id`;
    await logEvent(tx, enr.id, "enrolled", {
      actor: input.actor, to: "AWAITING_FORM", reason: `${input.source} ${input.sourceRef}`,
      payload: { croId: cro?.id ?? null },
    });

    const token = await mintToken(tx, enr.id, "form", s.linkExpiryDays);
    await enqueueMessage(tx, {
      enrollmentId: enr.id, recipientType: "parent", recipientId: parent.id,
      templateKey: "onboarding_link", channelKey: "onboarding_link",
      dedupeKey: `${enr.id}:onboarding_link`, vars: { link: formLink(token) },
    });
    if (cro) {
      await enqueueMessage(tx, {
        enrollmentId: enr.id, recipientType: "cro", recipientId: cro.id,
        templateKey: "cro_new_student", channelKey: "cro", dedupeKey: `${enr.id}:cro_new_student`,
      });
    } else {
      await logEvent(tx, enr.id, "no_cro", { reason: "no CRO in staff; nobody assigned" });
    }
    return { enrollmentId: enr.id as string, duplicate: false };
  });
}
