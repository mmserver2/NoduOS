const reject=(code,message)=>{throw Object.assign(new Error(message),{status:409,code});};
// The row lock also serializes new FK references against removal.
export async function removeDeviceRecord(client,scope,id,beforeDelete=async()=>{}){
 const args=[id,scope.tenantId,scope.contextId];
 const row=(await client.query('SELECT * FROM ops.devices WHERE id=$1 AND tenant_id=$2 AND context_id=$3 FOR UPDATE',args)).rows[0];
 if(!row)return null;
 const pending=await client.query("SELECT 1 FROM ops.person_device_access WHERE device_id=$1 AND tenant_id=$2 AND context_id=$3 AND (desired_enabled OR sync_status<>'removed') LIMIT 1",args);
 if(pending.rowCount)reject('DEVICE_FACIAL_ACCESS_PENDING','Revogue e confirme os acessos das pessoas neste facial antes de excluir o equipamento.');
 // A removed camera or controller must never leave a remotely openable point.
 // Preserve the point itself and its location history, but drop permissions so
 // a later replacement cannot silently inherit the deleted device's grants.
 const points=await client.query('SELECT id FROM community.access_points WHERE tenant_id=$2 AND context_id=$3 AND (device_id=$1 OR camera_device_id=$1)',args);
 if(points.rowCount){
  const pointIds=points.rows.map(point=>point.id);
  await client.query('UPDATE community.person_opening_permissions SET enabled=false,updated_at=now() WHERE tenant_id=$2 AND context_id=$3 AND access_point_id=ANY($1::uuid[])',[pointIds,scope.tenantId,scope.contextId]);
  await client.query(`UPDATE community.access_points
    SET device_id=CASE WHEN device_id=$1 THEN NULL ELSE device_id END,
        camera_device_id=CASE WHEN camera_device_id=$1 THEN NULL ELSE camera_device_id END,
        opening_enabled=false,
        status=CASE WHEN device_id=$1 THEN 'inactive' ELSE status END
    WHERE tenant_id=$2 AND context_id=$3 AND id=ANY($4::uuid[])`,[id,scope.tenantId,scope.contextId,pointIds]);
 }
 await beforeDelete(row);
 await client.query('DELETE FROM ops.person_device_access WHERE device_id=$1 AND tenant_id=$2 AND context_id=$3',args);
 await client.query('DELETE FROM ops.devices WHERE id=$1 AND tenant_id=$2 AND context_id=$3',args);
 return row;
}
