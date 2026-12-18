-- 002_engine.sql — extra columns the engine needs.

-- Which stage a message belongs to. Set only for reminders/nudges ("stage-bound"):
-- if the enrollment leaves that stage (or is paused), its unsent deliveries are cancelled.
ALTER TABLE messages ADD COLUMN stage text;
-- The body rendered for EVERY channel at enqueue time, so a later fallback channel
-- sends exactly the text we decided on (and a crash-resend rebuilds nothing).
ALTER TABLE messages ADD COLUMN bodies jsonb NOT NULL DEFAULT '{}';

-- After the CRO call task, we send a few daily parent nudges. Counted separately so
-- reminders_sent keeps meaning "normal reminders in this stage".
ALTER TABLE enrollments ADD COLUMN nudges_sent int NOT NULL DEFAULT 0;
-- What the parent typed in the form (school, city, exam prep, interests, consent).
ALTER TABLE enrollments ADD COLUMN form_data jsonb;

-- The sender and the callback processor look these up a lot.
CREATE INDEX deliveries_sending ON deliveries (lease_until) WHERE status = 'sending';
CREATE INDEX provider_outbox_due ON provider_outbox (callback_at) WHERE callback_done = false;
CREATE INDEX link_tokens_enr ON link_tokens (enrollment_id, purpose);
