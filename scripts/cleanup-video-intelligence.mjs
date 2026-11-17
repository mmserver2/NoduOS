import pg from 'pg';

const client=new pg.Client({host:process.env.PGHOST||'/var/run/postgresql',database:process.env.PGDATABASE||'noduos',user:process.env.PGUSER||'postgres',application_name:'noduos-video-evidence-retention'});
await client.connect();
try{
  await client.query('BEGIN');
  await client.query("SET LOCAL lock_timeout='5s'");
  await client.query("SET LOCAL statement_timeout='60s'");
  await client.query('SET LOCAL ROLE noduos_owner');
  const lpr=await client.query("UPDATE ops.video_lpr_events SET evidence_jpeg=NULL,evidence_sha256=NULL,evidence_expires_at=NULL WHERE evidence_jpeg IS NOT NULL AND evidence_expires_at<=now()");
  const intelligence=await client.query("UPDATE ops.video_intelligence_incidents SET evidence_jpeg=NULL,evidence_sha256=NULL,evidence_expires_at=NULL WHERE evidence_jpeg IS NOT NULL AND evidence_expires_at<=now()");
  await client.query('COMMIT');
  console.log(JSON.stringify({lprEvidenceRemoved:lpr.rowCount,intelligenceEvidenceRemoved:intelligence.rowCount}));
}catch(error){await client.query('ROLLBACK').catch(()=>{});console.error(error.message);process.exitCode=1}finally{await client.end()}
