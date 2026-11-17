\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE noduos_owner;
SET LOCAL lock_timeout='5s';
CREATE TABLE cowork.rooms (
 id uuid PRIMARY KEY,tenant_id uuid NOT NULL,context_id uuid NOT NULL,type_id uuid NOT NULL,
 name text NOT NULL CHECK(char_length(name) BETWEEN 1 AND 80),
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','maintenance','inactive')),
 version integer NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,context_id,id),UNIQUE(context_id,name),
 FOREIGN KEY(tenant_id,context_id) REFERENCES core.contexts(tenant_id,id)
);
CREATE TABLE cowork.room_blocks (
 id uuid PRIMARY KEY,tenant_id uuid NOT NULL,context_id uuid NOT NULL,room_id uuid NOT NULL,
 day date NOT NULL,start_minute integer NOT NULL CHECK(start_minute>=0),end_minute integer NOT NULL CHECK(end_minute<=1440 AND end_minute>start_minute),
 reason text NOT NULL DEFAULT '',cancelled_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,context_id,room_id) REFERENCES cowork.rooms(tenant_id,context_id,id)
);
CREATE INDEX room_blocks_lookup ON cowork.room_blocks(context_id,room_id,day) WHERE cancelled_at IS NULL;
ALTER TABLE cowork.requests ADD COLUMN room_id uuid;
ALTER TABLE cowork.requests ADD COLUMN room_name text;
ALTER TABLE cowork.requests ADD CONSTRAINT request_room_scope FOREIGN KEY(tenant_id,context_id,room_id) REFERENCES cowork.rooms(tenant_id,context_id,id);
ALTER TABLE cowork.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE cowork.room_blocks ENABLE ROW LEVEL SECURITY;
CREATE POLICY scope ON cowork.rooms USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true)) WITH CHECK(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true));
CREATE POLICY scope ON cowork.room_blocks USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true)) WITH CHECK(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true));
GRANT SELECT,INSERT,UPDATE ON cowork.rooms,cowork.room_blocks TO noduos_app;
-- Confirmed inventory only. Names are provisional, editable labels, not physical lock mappings.
INSERT INTO cowork.rooms(id,tenant_id,context_id,type_id,name)
SELECT gen_random_uuid(),s.tenant_id,s.context_id,(t->>'id')::uuid,(t->>'name')||' '||lpad(n::text,2,'0')
FROM cowork.sites s CROSS JOIN LATERAL jsonb_array_elements(s.config->'types') t
CROSS JOIN LATERAL generate_series(1,CASE t->>'name' WHEN 'Classic' THEN 9 WHEN 'Lounge' THEN 2 WHEN 'Hub' THEN 4 ELSE 0 END) n
WHERE s.context_id='cbaa5f5a-7563-4219-aee2-7170652cdd75'
ON CONFLICT(context_id,name) DO NOTHING;
COMMIT;
