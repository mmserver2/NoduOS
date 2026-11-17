// Personal account operations never accept a target user or context from the client.
export async function accountHandler(req,res,url,session,correlationId,d){
 if(url.pathname!=='/v1/account')return false;
 const {send,fail,query,readJson,text,sameOrigin,rateLimit,verifyPassword,hashPassword,tokenHash,bearer,refreshCookie}=d;
 if(req.method==='GET'){
  const r=await query('SELECT * FROM core.get_session($1,\'access\')',[tokenHash(bearer(req))]);
  const u=r.rows[0];if(!u)fail(401,'SESSION_EXPIRED','Entre novamente.');
  send(res,200,{name:u.user_name,email:u.email,contextName:u.context_name,role:u.role},correlationId);return true;
 }
 if(req.method!=='PATCH')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
 sameOrigin(req);rateLimit('account-change:'+session.userId,8,15*60*1000);
 const body=await readJson(req);
 if(Object.keys(body).some(k=>!['name','email','currentPassword','newPassword','confirmation'].includes(k)))fail(400,'VALIDATION_ERROR','Campo de conta não permitido.');
 const name=text(body.name,'Nome',120),email=text(body.email,'E-mail',254).toLowerCase();
 if(name.length<2||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail(400,'VALIDATION_ERROR','Confira o nome e o e-mail.');
 const current=await query('SELECT * FROM core.get_login_user($1)',[session.user.email]);
 const u=current.rows[0];if(!u||u.user_id!==session.userId)fail(401,'SESSION_EXPIRED','Entre novamente.');
 const changingPassword=Boolean(body.newPassword);
 if(changingPassword&&(typeof body.newPassword!=='string'||body.newPassword.length<8||body.newPassword.length>128||body.newPassword!==body.confirmation))fail(400,'PASSWORD_INVALID','Use uma senha de 8 a 128 caracteres e confirme o mesmo valor.');
 if((email!==session.user.email||changingPassword)&&!(await verifyPassword(body.currentPassword,u.password_salt,u.password_hash,u.password_params)))fail(403,'CURRENT_PASSWORD_INVALID','A senha atual está incorreta.');
 if(changingPassword&&body.currentPassword===body.newPassword)fail(400,'PASSWORD_UNCHANGED','Escolha uma senha diferente da atual.');
 const password=changingPassword?await hashPassword(body.newPassword):null;
 let result;try{result=await query('SELECT core.update_self_account($1,$2,$3,$4,$5,$6,$7,$8) AS account',[tokenHash(bearer(req)),u.password_hash,name,email,password?.salt||null,password?.hash||null,password?JSON.stringify(password.params):null,correlationId]);}
 catch(error){if(error.code==='23505')fail(409,'EMAIL_UNAVAILABLE','Este e-mail não está disponível.');if(['40001','42501'].includes(error.code))fail(409,'ACCOUNT_CHANGED','Sua sessão ou conta mudou. Entre novamente.');throw error;}
 const account=result.rows[0].account;
 send(res,200,account,correlationId,account.reauthenticate?{'set-cookie':refreshCookie('',0)}:{});return true;
}
