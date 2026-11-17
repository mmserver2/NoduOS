ALTER TABLE community.access_points ADD COLUMN IF NOT EXISTS mip_device_address smallint;
ALTER TABLE ops.devices ADD COLUMN IF NOT EXISTS stream_channel smallint NOT NULL DEFAULT 1;
ALTER TABLE ops.person_device_access ADD COLUMN IF NOT EXISTS intelbras_owner_verified boolean NOT NULL DEFAULT false;
ALTER TABLE community.access_points ADD CONSTRAINT access_points_mip_device_address_check CHECK (mip_device_address IS NULL OR mip_device_address BETWEEN 1 AND 26);
ALTER TABLE ops.devices ADD CONSTRAINT devices_stream_channel_check CHECK (stream_channel BETWEEN 1 AND 128);
GRANT UPDATE(mip_device_address) ON community.access_points TO noduos_app;
GRANT UPDATE(stream_channel) ON ops.devices TO noduos_app;
GRANT UPDATE(intelbras_owner_verified) ON ops.person_device_access TO noduos_app;
