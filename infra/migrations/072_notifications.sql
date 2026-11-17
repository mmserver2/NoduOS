CREATE TABLE ops.notifications (
 id uuid PRIMARY KEY,
 tenant_id uuid NOT NULL,
 context_id uuid NOT NULL,
 recipient_user_id uuid REFERENCES core.users(id),
 source_key text NOT NULL,
 category text NOT NULL,
 severity text NOT NULL CHECK (severity IN ('low','medium','high','critical')),
 title text NOT NULL,
 detail text NOT NULL DEFAULT '',
 target_type text NOT NULL CHECK (target_type IN ('parking','video','overview')),
 target_id uuid,
 occurred_at timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (tenant_id,context_id,source_key),
 FOREIGN KEY (tenant_id,context_id) REFERENCES core.contexts(tenant_id,id)
);
CREATE INDEX notifications_scope_time ON ops.notifications(tenant_id,context_id,created_at DESC,id);
ALTER TABLE ops.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE ops.notifications FORCE ROW LEVEL SECURITY;
CREATE POLICY notifications_scope ON ops.notifications
 USING (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND (recipient_user_id IS NULL OR recipient_user_id::text=current_setting('app.user_id',true)))
 WITH CHECK (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true));
GRANT SELECT,INSERT ON ops.notifications TO noduos_app;

CREATE TABLE ops.notification_receipts (
 tenant_id uuid NOT NULL, context_id uuid NOT NULL, user_id uuid NOT NULL REFERENCES core.users(id),
 notification_id uuid NOT NULL REFERENCES ops.notifications(id) ON DELETE CASCADE,
 read_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (tenant_id,context_id,user_id,notification_id)
);
ALTER TABLE ops.notification_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE ops.notification_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY notification_receipts_scope ON ops.notification_receipts
 USING (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND user_id::text=current_setting('app.user_id',true))
 WITH CHECK (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND user_id::text=current_setting('app.user_id',true));
GRANT SELECT,INSERT ON ops.notification_receipts TO noduos_app;

CREATE TABLE ops.notification_preferences (
 tenant_id uuid NOT NULL, context_id uuid NOT NULL, user_id uuid NOT NULL REFERENCES core.users(id),
 panel_enabled boolean NOT NULL DEFAULT true, push_enabled boolean NOT NULL DEFAULT true,
 include_critical_descendants boolean NOT NULL DEFAULT false,
 categories jsonb NOT NULL DEFAULT '{}'::jsonb,
 PRIMARY KEY (tenant_id,context_id,user_id)
);
ALTER TABLE ops.notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE ops.notification_preferences FORCE ROW LEVEL SECURITY;
CREATE POLICY notification_preferences_scope ON ops.notification_preferences
 USING (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND user_id::text=current_setting('app.user_id',true))
 WITH CHECK (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND user_id::text=current_setting('app.user_id',true));
GRANT SELECT,INSERT,UPDATE ON ops.notification_preferences TO noduos_app;

CREATE TABLE ops.notification_devices (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL, context_id uuid NOT NULL, user_id uuid NOT NULL REFERENCES core.users(id), session_id uuid NOT NULL REFERENCES core.user_sessions(id),
 endpoint text NOT NULL, p256dh text NOT NULL, auth text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz,
 UNIQUE (tenant_id,context_id,user_id,session_id,endpoint),
 FOREIGN KEY (tenant_id,context_id) REFERENCES core.contexts(tenant_id,id)
);
ALTER TABLE ops.notification_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE ops.notification_devices FORCE ROW LEVEL SECURITY;
CREATE POLICY notification_devices_scope ON ops.notification_devices
 USING (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND user_id::text=current_setting('app.user_id',true))
 WITH CHECK (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND user_id::text=current_setting('app.user_id',true));
GRANT SELECT,INSERT,UPDATE ON ops.notification_devices TO noduos_app;

CREATE TABLE ops.notification_push_deliveries (
 notification_id uuid NOT NULL REFERENCES ops.notifications(id) ON DELETE CASCADE,
 device_id uuid NOT NULL REFERENCES ops.notification_devices(id) ON DELETE CASCADE,
 status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed')),
 attempts integer NOT NULL DEFAULT 0, next_attempt_at timestamptz NOT NULL DEFAULT now(),
 sent_at timestamptz, last_error text,
 PRIMARY KEY (notification_id,device_id)
);
CREATE INDEX notification_push_pending ON ops.notification_push_deliveries(next_attempt_at) WHERE status='pending';

CREATE TABLE ops.notification_monitor_state (
 tenant_id uuid NOT NULL, context_id uuid NOT NULL, monitor text NOT NULL,
 state text NOT NULL CHECK (state IN ('online','offline','unknown')),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (tenant_id,context_id,monitor)
);
