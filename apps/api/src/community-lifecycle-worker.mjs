import pg from 'pg';
// Dedicated maintenance process. No web session or open page is required.
// Recovery is derived from durable due records, not an in-memory timer queue.
if(!process.env.DATABASE_URL)throw new Error('DATABASE_URL required');
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1,connectionTimeoutMillis:5000,application_name:'noduos-community-lifecycle'});
pool.on('error',()=>console.error(JSON.stringify({event:'community.lifecycle.connection_error'})));
let stopping=false,wake;
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{stopping=true;wake?.();});
try{
 while(!stopping){
  const client=await pool.connect().catch(()=>null);
  if(client){
   try{
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='15s'");
    const result=(await client.query('SELECT community.maintain_lifecycle() AS result')).rows[0].result;
    await client.query('COMMIT');
    console.log(JSON.stringify({event:'community.lifecycle.completed',...result}));
   }catch(error){
    await client.query('ROLLBACK').catch(()=>{});
    console.error(JSON.stringify({event:'community.lifecycle.failed',code:error.code||'WORKER_FAILED'}));
   }finally{client.release();}
  }else console.error(JSON.stringify({event:'community.lifecycle.connection_error'}));
  if(!stopping)await new Promise(resolve=>{const timer=setTimeout(resolve,15000);wake=()=>{clearTimeout(timer);resolve();};});
 }
}finally{await pool.end();}
