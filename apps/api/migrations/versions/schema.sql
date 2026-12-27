CREATE TABLE workspaces (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), revision integer NOT NULL DEFAULT 1,
 slug varchar(64) UNIQUE NOT NULL, name varchar(100) NOT NULL, timezone text NOT NULL DEFAULT 'Asia/Kolkata', target_days integer NOT NULL DEFAULT 7 CHECK(target_days BETWEEN 1 AND 365)
);

CREATE TABLE users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), revision integer NOT NULL DEFAULT 1,
 subject text UNIQUE NOT NULL, display_name text NOT NULL, staff_enabled boolean NOT NULL DEFAULT false
);

CREATE TABLE sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 token_hash text UNIQUE NOT NULL, user_id uuid NOT NULL REFERENCES users(id), expires_at timestamptz NOT NULL, verified_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE memberships (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), revision integer NOT NULL DEFAULT 1,
 user_id uuid NOT NULL REFERENCES users(id), role text NOT NULL CHECK(role IN ('owner','operator','reviewer')), active boolean NOT NULL DEFAULT true, UNIQUE(workspace_id,user_id), UNIQUE(workspace_id,id)
);

CREATE TABLE customers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), revision integer NOT NULL DEFAULT 1,
 reference text NOT NULL, user_id uuid REFERENCES users(id), review_required boolean NOT NULL DEFAULT false, UNIQUE(workspace_id,reference), UNIQUE(workspace_id,user_id), UNIQUE(workspace_id,id)
);

CREATE TABLE notices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), revision integer NOT NULL DEFAULT 1,
 version integer NOT NULL, body text NOT NULL, language text NOT NULL, contact text NOT NULL, state text NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','published','superseded')), published_at timestamptz, UNIQUE(workspace_id,version), UNIQUE(workspace_id,id)
);

CREATE TABLE purposes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), revision integer NOT NULL DEFAULT 1,
 key text NOT NULL, description text NOT NULL, categories text NOT NULL, retired_at timestamptz, UNIQUE(workspace_id,key), UNIQUE(workspace_id,id)
);

CREATE TABLE notice_purposes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), revision integer NOT NULL DEFAULT 1,
 notice_id uuid NOT NULL, purpose_id uuid NOT NULL, wording text NOT NULL, UNIQUE(workspace_id,notice_id,purpose_id), FOREIGN KEY (workspace_id,notice_id) REFERENCES notices(workspace_id,id), FOREIGN KEY (workspace_id,purpose_id) REFERENCES purposes(workspace_id,id), UNIQUE(workspace_id,id)
);

CREATE TABLE notice_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), revision integer NOT NULL DEFAULT 1,
 notice_id uuid NOT NULL, notice_revision integer NOT NULL, rule_version text NOT NULL, check_key text NOT NULL, passage_start integer, passage_end integer, outcome text NOT NULL DEFAULT 'pending', reviewer_id uuid REFERENCES users(id), UNIQUE(workspace_id,notice_id,notice_revision,check_key), FOREIGN KEY (workspace_id,notice_id) REFERENCES notices(workspace_id,id), UNIQUE(workspace_id,id)
);

CREATE TABLE consent_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id),
 customer_id uuid NOT NULL, notice_id uuid NOT NULL, purpose_id uuid NOT NULL, action text NOT NULL CHECK(action IN ('grant','refuse','withdraw')), sequence integer NOT NULL, occurred_at timestamptz NOT NULL DEFAULT now(), actor_id uuid NOT NULL REFERENCES users(id), receipt text NOT NULL, UNIQUE(workspace_id,receipt), UNIQUE(workspace_id,customer_id,purpose_id,sequence), FOREIGN KEY(workspace_id,notice_id,purpose_id) REFERENCES notice_purposes(workspace_id,notice_id,purpose_id), FOREIGN KEY (workspace_id,customer_id) REFERENCES customers(workspace_id,id), UNIQUE(workspace_id,id)
);

CREATE TABLE follow_ups (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), revision integer NOT NULL DEFAULT 1,
 event_id uuid NOT NULL, owner_id uuid, status text NOT NULL DEFAULT 'pending', evidence text, completed_at timestamptz, UNIQUE(workspace_id,event_id), FOREIGN KEY (workspace_id,event_id) REFERENCES consent_events(workspace_id,id), FOREIGN KEY (workspace_id,owner_id) REFERENCES memberships(workspace_id,id), UNIQUE(workspace_id,id)
);

CREATE TABLE scans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), revision integer NOT NULL DEFAULT 1,
 reference text NOT NULL, row_count integer NOT NULL CHECK(row_count BETWEEN 0 AND 10000), column_count integer NOT NULL CHECK(column_count BETWEEN 1 AND 100), detector_version text NOT NULL, created_by uuid NOT NULL REFERENCES users(id), UNIQUE(workspace_id,reference), UNIQUE(workspace_id,id)
);

CREATE TABLE findings (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), revision integer NOT NULL DEFAULT 1,
 scan_id uuid NOT NULL, column_index integer NOT NULL CHECK(column_index BETWEEN 1 AND 100), detector text NOT NULL, match_count integer NOT NULL CHECK(match_count BETWEEN 1 AND 10000), assignee_id uuid, status text NOT NULL DEFAULT 'open', reason_code text, UNIQUE(workspace_id,scan_id,column_index,detector), FOREIGN KEY (workspace_id,scan_id) REFERENCES scans(workspace_id,id), FOREIGN KEY (workspace_id,assignee_id) REFERENCES memberships(workspace_id,id), UNIQUE(workspace_id,id)
);

CREATE TABLE requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), revision integer NOT NULL DEFAULT 1,
 reference text NOT NULL, customer_id uuid NOT NULL, kind text NOT NULL, status text NOT NULL DEFAULT 'received', assignee_id uuid, received_at timestamptz NOT NULL DEFAULT now(), target_at date NOT NULL, verified_at timestamptz, verified_by uuid REFERENCES users(id), details text NOT NULL, internal_note text, response text, evidence text, UNIQUE(workspace_id,reference), FOREIGN KEY (workspace_id,customer_id) REFERENCES customers(workspace_id,id), FOREIGN KEY (workspace_id,assignee_id) REFERENCES memberships(workspace_id,id), UNIQUE(workspace_id,id)
);

CREATE TABLE incidents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), revision integer NOT NULL DEFAULT 1,
 reference text NOT NULL, exercise boolean NOT NULL, awareness_at timestamptz NOT NULL, scope text NOT NULL, owner_id uuid NOT NULL, status text NOT NULL DEFAULT 'open', containment text, UNIQUE(workspace_id,reference), FOREIGN KEY (workspace_id,owner_id) REFERENCES memberships(workspace_id,id), UNIQUE(workspace_id,id)
);

CREATE TABLE notifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), revision integer NOT NULL DEFAULT 1,
 incident_id uuid NOT NULL, audience text NOT NULL CHECK(audience IN ('affected_people','board')), applicability text NOT NULL DEFAULT 'undecided', rationale text, target_at timestamptz, sent_at timestamptz, evidence text, UNIQUE(workspace_id,incident_id,audience), FOREIGN KEY (workspace_id,incident_id) REFERENCES incidents(workspace_id,id), UNIQUE(workspace_id,id)
);

CREATE TABLE readiness_checks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), revision integer NOT NULL DEFAULT 1,
 key text NOT NULL, evidence_type text NOT NULL, evidence_id uuid NOT NULL, evidence_revision integer NOT NULL, confirmed_by uuid REFERENCES users(id), confirmed_at timestamptz, UNIQUE(workspace_id,key), UNIQUE(workspace_id,id)
);

CREATE TABLE audit_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id),
 actor_id uuid NOT NULL REFERENCES users(id), action text NOT NULL, resource_type text NOT NULL, resource_id uuid NOT NULL, occurred_at timestamptz NOT NULL DEFAULT now(), request_id uuid NOT NULL, change text, UNIQUE(workspace_id,id)
);

CREATE TABLE idempotency_keys (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id),
 actor_id uuid NOT NULL REFERENCES users(id), operation text NOT NULL, key uuid NOT NULL, fingerprint text NOT NULL, result jsonb NOT NULL, expiry timestamptz NOT NULL, UNIQUE(workspace_id,actor_id,operation,key), UNIQUE(workspace_id,id)
);

CREATE UNIQUE INDEX one_current_notice ON notices(workspace_id,language) WHERE state='published';
CREATE INDEX request_queue ON requests(workspace_id,status,target_at,id);
CREATE INDEX finding_queue ON findings(workspace_id,status);
CREATE INDEX incident_queue ON incidents(workspace_id,status);
CREATE INDEX consent_history ON consent_events(workspace_id,customer_id,purpose_id,sequence DESC);
CREATE INDEX audit_timeline ON audit_events(workspace_id,occurred_at DESC,id DESC);
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO shield_app;
REVOKE ALL ON alembic_version FROM shield_app;
GRANT DELETE ON sessions,idempotency_keys,notice_purposes TO shield_app;
REVOKE UPDATE,DELETE ON audit_events,consent_events FROM shield_app;

ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
CREATE POLICY workspace_boundary ON memberships TO shield_app USING (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid) WITH CHECK (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid);

ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
CREATE POLICY workspace_boundary ON customers TO shield_app USING (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid) WITH CHECK (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid);

ALTER TABLE notices ENABLE ROW LEVEL SECURITY;
CREATE POLICY workspace_boundary ON notices TO shield_app USING (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid) WITH CHECK (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid);

ALTER TABLE purposes ENABLE ROW LEVEL SECURITY;
CREATE POLICY workspace_boundary ON purposes TO shield_app USING (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid) WITH CHECK (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid);

ALTER TABLE notice_purposes ENABLE ROW LEVEL SECURITY;
CREATE POLICY workspace_boundary ON notice_purposes TO shield_app USING (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid) WITH CHECK (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid);

ALTER TABLE notice_reviews ENABLE ROW LEVEL SECURITY;
CREATE POLICY workspace_boundary ON notice_reviews TO shield_app USING (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid) WITH CHECK (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid);

ALTER TABLE consent_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY workspace_boundary ON consent_events TO shield_app USING (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid) WITH CHECK (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid);

ALTER TABLE follow_ups ENABLE ROW LEVEL SECURITY;
CREATE POLICY workspace_boundary ON follow_ups TO shield_app USING (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid) WITH CHECK (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid);

ALTER TABLE scans ENABLE ROW LEVEL SECURITY;
CREATE POLICY workspace_boundary ON scans TO shield_app USING (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid) WITH CHECK (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid);

ALTER TABLE findings ENABLE ROW LEVEL SECURITY;
CREATE POLICY workspace_boundary ON findings TO shield_app USING (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid) WITH CHECK (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid);

ALTER TABLE requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY workspace_boundary ON requests TO shield_app USING (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid) WITH CHECK (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid);

ALTER TABLE incidents ENABLE ROW LEVEL SECURITY;
CREATE POLICY workspace_boundary ON incidents TO shield_app USING (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid) WITH CHECK (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid);

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY workspace_boundary ON notifications TO shield_app USING (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid) WITH CHECK (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid);

ALTER TABLE readiness_checks ENABLE ROW LEVEL SECURITY;
CREATE POLICY workspace_boundary ON readiness_checks TO shield_app USING (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid) WITH CHECK (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid);

ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY workspace_boundary ON audit_events TO shield_app USING (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid) WITH CHECK (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid);

ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;
CREATE POLICY workspace_boundary ON idempotency_keys TO shield_app USING (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid) WITH CHECK (workspace_id = nullif(current_setting('shield.workspace',true),'')::uuid);

CREATE POLICY own_bindings ON memberships FOR SELECT TO shield_app USING (user_id = nullif(current_setting('shield.actor',true),'')::uuid);

CREATE POLICY own_bindings ON customers FOR SELECT TO shield_app USING (user_id = nullif(current_setting('shield.actor',true),'')::uuid);

CREATE TABLE retention_holds (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES workspaces(id),
 request_id uuid NOT NULL,
 active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 revision integer NOT NULL DEFAULT 1,
 UNIQUE(workspace_id,request_id),
 FOREIGN KEY(workspace_id,request_id) REFERENCES requests(workspace_id,id)
);
ALTER TABLE requests ADD COLUMN purged_at timestamptz;
ALTER TABLE requests ALTER COLUMN details DROP NOT NULL;

GRANT USAGE ON SCHEMA public TO shield_retention;
GRANT SELECT ON workspaces,users,requests,retention_holds TO shield_retention;
GRANT UPDATE(details,internal_note,response,evidence,purged_at,revision,updated_at) ON requests TO shield_retention;
GRANT INSERT ON audit_events TO shield_retention;
ALTER TABLE retention_holds ENABLE ROW LEVEL SECURITY;
CREATE POLICY retention_scope ON retention_holds TO shield_retention USING (workspace_id=nullif(current_setting('shield.workspace',true),'')::uuid);
CREATE POLICY retention_candidates ON requests TO shield_retention USING (workspace_id=nullif(current_setting('shield.workspace',true),'')::uuid AND status IN ('completed','declined','withdrawn'));
CREATE POLICY retention_audit ON audit_events FOR INSERT TO shield_retention WITH CHECK (workspace_id=nullif(current_setting('shield.workspace',true),'')::uuid);
