ALTER TABLE ops.intelbras_access_events ADD COLUMN device_user_id text;
GRANT UPDATE (device_user_id) ON ops.intelbras_access_events TO noduos_app;
CREATE OR REPLACE VIEW ops.manager_access_events WITH (security_invoker=true) AS
 SELECT tenant_id,context_id,device_id,event_key,occurred_at,person_name,employee_no,major,minor,'hikvision'::text AS source,NULL::integer AS access_method,NULL::text AS access_result,NULL::integer AS access_door,NULL::text AS access_direction,NULL::text AS reader_id,NULL::integer AS failure_code,NULL::text AS device_user_id FROM ops.facial_access_events WHERE minor IN (75,76,77,78)
 UNION ALL
 SELECT tenant_id,context_id,device_id,event_key,occurred_at,person_name,employee_no,NULL::integer AS major,NULL::integer AS minor,'intelbras'::text AS source,access_method,access_result,access_door,access_direction,reader_id,failure_code,device_user_id FROM ops.intelbras_access_events;
