CREATE TABLE IF NOT EXISTS voip.user_intercom_preferences (
 tenant_id uuid NOT NULL,
 context_id uuid NOT NULL,
 user_id uuid NOT NULL REFERENCES core.users(id) ON DELETE CASCADE,
 enabled boolean NOT NULL DEFAULT false,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,context_id,user_id),
 FOREIGN KEY(tenant_id,context_id) REFERENCES core.contexts(tenant_id,id)
);

ALTER TABLE voip.user_intercom_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE voip.user_intercom_preferences FORCE ROW LEVEL SECURITY;

CREATE POLICY voip_user_intercom_preference_self ON voip.user_intercom_preferences
 FOR ALL
 USING(tenant_id::text=current_setting('app.tenant_id',true)
   AND context_id::text=current_setting('app.context_id',true)
   AND user_id::text=current_setting('app.user_id',true))
 WITH CHECK(tenant_id::text=current_setting('app.tenant_id',true)
   AND context_id::text=current_setting('app.context_id',true)
   AND user_id::text=current_setting('app.user_id',true));

GRANT SELECT,INSERT,UPDATE ON voip.user_intercom_preferences TO noduos_app;
