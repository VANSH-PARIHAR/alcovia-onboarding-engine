// Every interesting thing that happens to an enrollment becomes a row in enrollment_events.
// WHY: "nothing fails silently". The admin timeline is just this table, in order.
export async function logEvent(
  tx: any, enrollmentId: string, type: string,
  opts: { actor?: string; reason?: string; from?: string | null; to?: string | null; payload?: object } = {},
) {
  await tx`
    INSERT INTO enrollment_events (enrollment_id, type, from_stage, to_stage, actor, reason, payload)
    VALUES (${enrollmentId}, ${type}, ${opts.from ?? null}, ${opts.to ?? null}, ${opts.actor ?? "system"},
            ${opts.reason ?? null}, ${tx.json((opts.payload ?? {}) as any)})`;
}
