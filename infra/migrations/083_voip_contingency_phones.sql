-- Additive and inactive until the API and call worker are deployed together.
-- The ordered list belongs to the existing, tenant-scoped unit policy.
CREATE TABLE IF NOT EXISTS voip.unit_contingency_phones (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 policy_id uuid NOT NULL REFERENCES voip.unit_call_policies(id) ON DELETE CASCADE,
 priority smallint NOT NULL CHECK (priority BETWEEN 1 AND 5),
 international_number text NOT NULL CHECK (international_number ~ '^[1-9][0-9]{7,14}$'),
 enabled boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (policy_id,priority),
 UNIQUE (policy_id,international_number)
);
ALTER TABLE voip.unit_contingency_phones ENABLE ROW LEVEL SECURITY;
ALTER TABLE voip.unit_contingency_phones FORCE ROW LEVEL SECURITY;
REVOKE ALL ON voip.unit_contingency_phones FROM PUBLIC;
CREATE POLICY unit_contingency_phones_read ON voip.unit_contingency_phones FOR SELECT
 USING (EXISTS (SELECT 1 FROM voip.unit_call_policies p WHERE p.id=policy_id));
CREATE POLICY unit_contingency_phones_insert ON voip.unit_contingency_phones FOR INSERT
 WITH CHECK (EXISTS (SELECT 1 FROM voip.unit_call_policies p WHERE p.id=policy_id));
CREATE POLICY unit_contingency_phones_update ON voip.unit_contingency_phones FOR UPDATE
 USING (EXISTS (SELECT 1 FROM voip.unit_call_policies p WHERE p.id=policy_id))
 WITH CHECK (EXISTS (SELECT 1 FROM voip.unit_call_policies p WHERE p.id=policy_id));
CREATE POLICY unit_contingency_phones_delete ON voip.unit_contingency_phones FOR DELETE
 USING (EXISTS (SELECT 1 FROM voip.unit_call_policies p WHERE p.id=policy_id));
GRANT SELECT,INSERT,UPDATE,DELETE ON voip.unit_contingency_phones TO noduos_app;
