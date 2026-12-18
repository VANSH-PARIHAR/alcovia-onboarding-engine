-- 003_admin.sql. "Needs attention" is a VIEW, never a stored flag:
-- WHY: a flag can drift from reality (someone fixes the number but forgets to clear it). A view is
-- recomputed from the facts on every read, so it is always exactly as true as the data.

CREATE VIEW needs_attention AS
WITH s AS (SELECT data FROM settings WHERE id = 1)
-- 1) a message that exhausted every channel: nobody got it
SELECT 'failed_send'::text AS kind, 'high'::text AS severity, e.id AS enrollment_id, st.name AS student_name,
       'Message could not be delivered' AS title,
       m.template_key || ' to ' || m.recipient_type || ' failed on every channel' ||
         coalesce(' (' || (SELECT d.last_error FROM deliveries d WHERE d.message_id = m.id AND d.last_error IS NOT NULL ORDER BY d.updated_at DESC LIMIT 1) || ')', '') AS detail,
       m.created_at AS at
FROM messages m JOIN enrollments e ON e.id = m.enrollment_id JOIN students st ON st.id = e.student_id
WHERE m.status = 'failed' AND e.closed_at IS NULL
  -- resolved once a later message of the same kind to the same person went out (e.g. after "Fix contact" + resend)
  AND NOT EXISTS (SELECT 1 FROM messages m2 WHERE m2.enrollment_id = m.enrollment_id AND m2.recipient_id = m.recipient_id
                  AND m2.template_key = m.template_key AND m2.created_at > m.created_at AND m2.status IN ('pending','sent','delivered'))
UNION ALL
-- 2) a bounced email (accepted by the provider, then bounced back)
SELECT 'bounced_email', 'medium', e.id, st.name, 'Email bounced',
       coalesce(d.to_address, '?') || ' bounced (' || m.template_key || ')', d.updated_at
FROM deliveries d JOIN messages m ON m.id = d.message_id JOIN enrollments e ON e.id = m.enrollment_id JOIN students st ON st.id = e.student_id
WHERE d.status = 'bounced' AND e.closed_at IS NULL
  -- only while that address is still on file: fixing the email clears it
  AND EXISTS (SELECT 1 FROM parents p WHERE p.student_id = e.student_id AND p.email = d.to_address
              UNION ALL SELECT 1 FROM students s2 WHERE s2.id = e.student_id AND s2.email = d.to_address)
UNION ALL
-- 3) a parent phone the provider says does not exist: no amount of retrying will fix it
SELECT 'invalid_number', 'high', e.id, st.name, 'Invalid phone number',
       p.name || '''s number ' || coalesce(p.phone, '?') || ' is not a valid number. Fix the contact, then resend.', e.stage_entered_at
FROM parents p JOIN students st ON st.id = p.student_id JOIN enrollments e ON e.student_id = st.id
WHERE p.phone_status = 'invalid' AND e.closed_at IS NULL
UNION ALL
-- 4) we don't know if the provider sent it (crash mid-send): a human must check before re-sending
SELECT 'uncertain_send', 'high', e.id, st.name, 'Send outcome unknown',
       d.channel || ' to ' || coalesce(d.to_address, '?') || ' may or may not have gone out', d.updated_at
FROM deliveries d JOIN messages m ON m.id = d.message_id JOIN enrollments e ON e.id = m.enrollment_id JOIN students st ON st.id = e.student_id
WHERE d.status = 'uncertain' AND e.closed_at IS NULL
UNION ALL
-- 5) escalated: reminders ran out, a CRO call task exists (level 2 = automation gave up)
SELECT 'escalated', CASE WHEN e.escalation_level >= 2 THEN 'high' ELSE 'medium' END, e.id, st.name,
       CASE WHEN e.escalation_level >= 2 THEN 'Escalated: automation has given up' ELSE 'Escalated to CRO' END,
       'Stuck in ' || e.stage || ' after ' || e.reminders_sent || ' reminders; CRO: ' || coalesce(c.name, 'unassigned'),
       coalesce(e.escalated_at, e.stage_entered_at)
FROM enrollments e JOIN students st ON st.id = e.student_id LEFT JOIN staff c ON c.id = st.cro_id
WHERE e.escalation_level >= 1 AND e.stage <> 'ACTIVE' AND e.closed_at IS NULL
UNION ALL
-- 6) stuck: in a non-final stage past the SLA (settings.stuckAfterHours), not paused, not already escalated
SELECT 'stuck', 'medium', e.id, st.name, 'Stuck past SLA',
       'In ' || e.stage || ' for ' || floor(extract(epoch FROM app_now() - e.stage_entered_at) / 3600)::int || 'h',
       e.stage_entered_at
FROM enrollments e JOIN students st ON st.id = e.student_id, s
WHERE e.stage <> 'ACTIVE' AND NOT e.paused AND e.escalation_level = 0 AND e.closed_at IS NULL
  AND app_now() - e.stage_entered_at > make_interval(hours => coalesce((s.data->>'stuckAfterHours')::int, 24))
UNION ALL
-- 7) a webhook whose signature failed, or that we couldn't process
SELECT 'bad_webhook', 'high', NULL::uuid, NULL::text,
       CASE WHEN NOT w.signature_ok THEN 'Webhook with a bad signature' ELSE 'Webhook failed to process' END,
       w.provider || ' event ' || w.event_id || coalesce(': ' || w.error, ''), w.received_at
FROM webhook_inbox w
WHERE NOT w.signature_ok OR w.error IS NOT NULL
UNION ALL
-- 8) the worker hasn't ticked for 30s of REAL time (heartbeat uses now(), not the business clock)
SELECT 'worker_down', 'high', NULL, NULL, 'Worker is not running',
       'Last tick: ' || coalesce(to_char(h.last_tick_at AT TIME ZONE 'Asia/Kolkata', 'DD Mon HH24:MI:SS') || ' IST', 'never'),
       coalesce(h.last_tick_at, now())
FROM worker_heartbeat h
WHERE h.last_tick_at IS NULL OR h.last_tick_at < now() - interval '30 seconds';
