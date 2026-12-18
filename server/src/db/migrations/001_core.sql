-- 001_core.sql — shared schema. Owned by the integrator. Add new tables in your OWN numbered file (002_engine.sql, 003_admin.sql ...).
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Business clock: fast-forward moves the REAL scheduler. Domain code must use app_now(), never now().
CREATE TABLE app_clock (id int PRIMARY KEY CHECK (id = 1), offset_seconds bigint NOT NULL DEFAULT 0);
INSERT INTO app_clock (id) VALUES (1);
CREATE FUNCTION app_now() RETURNS timestamptz LANGUAGE sql STABLE AS
$$ SELECT now() + make_interval(secs => (SELECT offset_seconds FROM app_clock WHERE id = 1)) $$;

CREATE TABLE staff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL, role text NOT NULL CHECK (role IN ('admin','cro')),
  email text NOT NULL, phone text
);

CREATE TABLE students (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL, grade int, phone text, email text,
  cro_id uuid REFERENCES staff(id),
  created_at timestamptz NOT NULL DEFAULT app_now()
);

CREATE TABLE parents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  name text NOT NULL, phone text, email text,
  phone_status text NOT NULL DEFAULT 'ok' CHECK (phone_status IN ('ok','invalid','not_on_whatsapp')),
  email_status text NOT NULL DEFAULT 'ok' CHECK (email_status IN ('ok','bounced')),
  -- nullable per-parent overrides: "WhatsApp-first" or "per-parent quiet hours" become a data change
  channel_order text[], quiet_tz text, window_start text, window_end text
);

-- Stages: AWAITING_FORM -> AWAITING_FIRST_LOGIN -> IN_APP_ONBOARDING -> ACTIVE  (paused / escalation sit BESIDE the stage)
CREATE TABLE enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('payment','trial')),
  source_ref text NOT NULL,
  stage text NOT NULL CHECK (stage IN ('AWAITING_FORM','AWAITING_FIRST_LOGIN','IN_APP_ONBOARDING','ACTIVE')),
  stage_entered_at timestamptz NOT NULL DEFAULT app_now(),
  paused boolean NOT NULL DEFAULT false,
  next_action_at timestamptz,             -- when the planner should next look at this enrollment (reminder due)
  reminders_sent int NOT NULL DEFAULT 0,  -- reminders in the CURRENT stage (reset on stage change)
  escalation_level int NOT NULL DEFAULT 0,-- 0 none, 1 CRO call task created, then daily parent nudges, 2 = gave up (needs human)
  escalated_at timestamptz,
  form_submitted_at timestamptz, first_login_at timestamptz, onboarded_at timestamptz, closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT app_now(),
  UNIQUE (source, source_ref)             -- layer 2 of idempotency: same payment / same trial click never enrolls twice
);
CREATE UNIQUE INDEX one_open_enrollment_per_student ON enrollments (student_id) WHERE closed_at IS NULL;
CREATE INDEX enrollments_due ON enrollments (next_action_at) WHERE paused = false AND closed_at IS NULL;

CREATE TABLE enrollment_events (
  id bigserial PRIMARY KEY,
  enrollment_id uuid NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
  type text NOT NULL,              -- e.g. enrolled, stage_changed, reminder_planned, escalated, paused, resumed, manual_resend, held_quiet_hours, delivery_failed, fallback
  from_stage text, to_stage text,
  actor text NOT NULL DEFAULT 'system',
  reason text, payload jsonb NOT NULL DEFAULT '{}',
  at timestamptz NOT NULL DEFAULT app_now()
);
CREATE INDEX enrollment_events_enr ON enrollment_events (enrollment_id, at);

-- layer 1 of idempotency: retried webhooks hit the primary key
CREATE TABLE webhook_inbox (
  provider text NOT NULL, event_id text NOT NULL,
  raw_body text NOT NULL, signature_ok boolean NOT NULL,
  received_at timestamptz NOT NULL DEFAULT app_now(),
  processed_at timestamptz, error text, duplicate_count int NOT NULL DEFAULT 0,
  PRIMARY KEY (provider, event_id)
);

-- one LOGICAL notification ("reminder #2 to parent"), however many channels it tries
CREATE TABLE messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_id uuid NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
  recipient_type text NOT NULL CHECK (recipient_type IN ('parent','student','cro')),
  recipient_id uuid NOT NULL,
  template_key text NOT NULL,      -- onboarding_link, form_reminder, cro_new_student, cro_reminder, apk_link, apk_reminder, cro_escalation, study_log_nudge ...
  routing text NOT NULL CHECK (routing IN ('all','single')),  -- all = every channel at once; single = fallback chain
  channel_order text[] NOT NULL,
  dedupe_key text NOT NULL UNIQUE, -- layer 3 of idempotency
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','delivered','failed','cancelled')),
  reason text,
  created_at timestamptz NOT NULL DEFAULT app_now()
);
CREATE INDEX messages_enr ON messages (enrollment_id, created_at);

-- one CHANNEL ATTEMPT of a message
CREATE TABLE deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),   -- also the provider idempotency key
  message_id uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('whatsapp','sms','email')),
  to_address text,
  body text,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','held','sending','sent','delivered','failed','bounced','dead','cancelled','uncertain')),
  send_after timestamptz NOT NULL DEFAULT app_now(),
  held_reason text,               -- e.g. 'quiet_hours' when pushed to 08:00
  lease_until timestamptz, lease_token uuid,
  attempts int NOT NULL DEFAULT 0,
  provider_msg_id text, error_class text CHECK (error_class IN ('transient','permanent','uncertain')), last_error text,
  sent_at timestamptz, delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT app_now(), updated_at timestamptz NOT NULL DEFAULT app_now()
);
CREATE INDEX deliveries_due ON deliveries (send_after) WHERE status IN ('queued','held');
CREATE INDEX deliveries_msg ON deliveries (message_id);

-- the MOCK provider's side (WhatsApp/SMS/email). This IS the "outbox view" the brief asks for.
CREATE TABLE provider_outbox (
  id bigserial PRIMARY KEY,
  idempotency_key uuid NOT NULL UNIQUE,     -- = deliveries.id; proves exactly one provider message per delivery, even across crashes
  provider_msg_id text NOT NULL UNIQUE,
  channel text NOT NULL, to_address text NOT NULL, body text NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT app_now(),
  outcome text NOT NULL DEFAULT 'pending',  -- delivered | failed | bounced | pending  (mock decides; callback fires later)
  callback_at timestamptz,                  -- when the mock will "call back" with the outcome
  callback_done boolean NOT NULL DEFAULT false
);

CREATE TABLE link_tokens (
  token_hash text PRIMARY KEY,              -- sha256(token); the token itself is never stored
  enrollment_id uuid NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('form','apk','student_session')),
  expires_at timestamptz NOT NULL,
  used_at timestamptz, revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT app_now()
);

CREATE TABLE settings (id int PRIMARY KEY CHECK (id = 1), data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), updated_by text);

CREATE TABLE templates (
  key text NOT NULL, channel text NOT NULL, body text NOT NULL,  -- body uses {{studentName}} {{parentName}} {{link}} {{croName}} ...
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (key, channel)
);

CREATE TABLE question_trees (
  version serial PRIMARY KEY, tree jsonb NOT NULL,
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published')),
  created_at timestamptz NOT NULL DEFAULT now(), created_by text
);

CREATE TABLE onboarding_answers (
  enrollment_id uuid NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
  tree_version int NOT NULL, question_id text NOT NULL, answer jsonb NOT NULL,
  answered_at timestamptz NOT NULL DEFAULT app_now(),
  PRIMARY KEY (enrollment_id, question_id)
);
ALTER TABLE enrollments ADD COLUMN tree_version int;  -- pinned at first login so edits never change a half-done session

CREATE TABLE worker_heartbeat (id int PRIMARY KEY CHECK (id = 1), last_tick_at timestamptz, last_stats jsonb NOT NULL DEFAULT '{}');
INSERT INTO worker_heartbeat (id) VALUES (1);

-- Stage 6 (engagement): one working rule = daily study log
CREATE TABLE study_logs (
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  log_date date NOT NULL, note text,
  created_at timestamptz NOT NULL DEFAULT app_now(),
  PRIMARY KEY (student_id, log_date)
);
