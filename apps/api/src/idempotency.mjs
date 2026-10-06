import { createHash } from "node:crypto";
import { safeIdempotencyKey } from "./security.mjs";

function reject(status, code, message) {
  throw Object.assign(new Error(message), { status, code });
}

function canonicalJson(value, depth = 0) {
  if (depth > 32) reject(400, "IDEMPOTENCY_INPUT_INVALID", "Comando inválido");
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(item => canonicalJson(item, depth + 1)).join(",")}]`;
  if (value && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(value[key], depth + 1)}`).join(",")}}`;
  }
  reject(400, "IDEMPOTENCY_INPUT_INVALID", "Comando inválido");
}

export function commandFingerprint(session, operation, input) {
  for (const value of [session.tenantId, session.contextId, session.userId, operation]) {
    if (typeof value !== "string" || !value) reject(400, "IDEMPOTENCY_SCOPE_REQUIRED", "Escopo do comando obrigatório");
  }
  return createHash("sha256").update(canonicalJson({
    version: 1, tenantId: session.tenantId, contextId: session.contextId,
    actorId: session.userId, operation, input,
  })).digest("hex");
}

// The caller must own one transaction spanning reservation, effect, audit and response.
// Authorization is required on every request, including a replay.
export async function executeIdempotent(client, key, session, operation, input, execute) {
  if (!safeIdempotencyKey(key)) reject(400, "IDEMPOTENCY_KEY_REQUIRED", "Idempotency-Key válido é obrigatório");
  const fingerprint = commandFingerprint(session, operation, input);
  const scope = [session.tenantId, session.contextId, operation, key];
  const inserted = await client.query(
    "INSERT INTO core.idempotency_keys (tenant_id, context_id, operation, idempotency_key, created_by, request_fingerprint) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id",
    [...scope, session.userId, fingerprint],
  );
  if (inserted.rowCount === 0) {
    const replay = await client.query(
      "SELECT created_by, request_fingerprint, response_status, response_body FROM core.idempotency_keys WHERE tenant_id=$1 AND context_id=$2 AND operation=$3 AND idempotency_key=$4",
      scope,
    );
    const record = replay.rows[0];
    if (!record) reject(409, "IDEMPOTENCY_IN_PROGRESS", "Operação idempotente em processamento");
    // Never infer a fingerprint for historical requests: their original input is unknown.
    if (!record.request_fingerprint || record.created_by !== session.userId || record.request_fingerprint !== fingerprint) {
      reject(409, "IDEMPOTENCY_CONFLICT", "Chave já utilizada por outro comando ou sem comprovação do pedido original");
    }
    if (record.response_body === null || record.response_status === null) {
      reject(409, "IDEMPOTENCY_IN_PROGRESS", "Operação idempotente em processamento");
    }
    return { status: record.response_status, body: record.response_body, replayed: true };
  }
  const outcome = await execute();
  await client.query(
    "UPDATE core.idempotency_keys SET response_status=$1, response_body=$2::jsonb, completed_at=now() WHERE id=$3",
    [outcome.status, JSON.stringify(outcome.body), inserted.rows[0].id],
  );
  return { ...outcome, replayed: false };
}
