// Public runtime entry for the Core-owned session lifecycle.
// The API supplies a tenant-scoped transaction; no HTTP listener or pool is created here.
export async function rotateSession(client, command) {
  const required = [command.sessionId, command.userId, command.tenantId, command.contextId];
  if (required.some(value => typeof value !== "string" || !value)) {
    throw Object.assign(new Error("Escopo da sessão obrigatório"), {status:401, code:"REFRESH_INVALID"});
  }
  const hashes = [command.previousRefreshHash, command.nextAccessHash, command.nextRefreshHash];
  if (hashes.some(value => typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value)) ||
      !Number.isInteger(command.accessTtlSeconds) || command.accessTtlSeconds <= 0 ||
      !Number.isInteger(command.refreshTtlSeconds) || command.refreshTtlSeconds <= 0) {
    throw Object.assign(new Error("Parâmetros de sessão inválidos"), {status:401, code:"REFRESH_INVALID"});
  }
  // Compare-and-swap: only one caller can consume a particular refresh token.
  const result = await client.query(
    `UPDATE core.user_sessions
     SET access_token_hash=$1, refresh_token_hash=$2,
         access_expires_at=clock_timestamp()+($3||' seconds')::interval,
         refresh_expires_at=clock_timestamp()+($4||' seconds')::interval,
         last_seen_at=clock_timestamp()
     WHERE id=$5 AND refresh_token_hash=$6 AND user_id=$7
       AND tenant_id=$8 AND context_id=$9
       AND revoked_at IS NULL AND refresh_expires_at>clock_timestamp()`,
    [command.nextAccessHash, command.nextRefreshHash, command.accessTtlSeconds,
      command.refreshTtlSeconds, command.sessionId, command.previousRefreshHash,
      command.userId, command.tenantId, command.contextId],
  );
  if (result.rowCount !== 1) {
    throw Object.assign(new Error("Sessão expirada ou já renovada"), {status:401, code:"REFRESH_INVALID"});
  }
}
