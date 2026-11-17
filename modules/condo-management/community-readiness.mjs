import {requireCommunityManager} from './community-manager.mjs';

// Readiness is deliberately computed from the operational records instead of
// being stored as a flag. A manager cannot accidentally mark a condominium as
// ready while a required role, policy or binding is missing.
const number=value=>Number.parseInt(String(value??0),10)||0;
const summaryQuery=`
 SELECT
  (SELECT count(*) FROM community.locations l JOIN ops.spaces s ON s.id=l.id AND s.tenant_id=l.tenant_id AND s.context_id=l.context_id WHERE l.tenant_id=$1 AND l.context_id=$2 AND s.status='active') AS spaces,
  (SELECT count(*) FROM community.locations l JOIN ops.spaces s ON s.id=l.id AND s.tenant_id=l.tenant_id AND s.context_id=l.context_id WHERE l.tenant_id=$1 AND l.context_id=$2 AND s.status='active' AND l.kind IN ('unit','room','shared_area')) AS usable_spaces,
  (SELECT count(*) FROM community.roles r WHERE r.tenant_id=$1 AND r.context_id=$2 AND r.status='active') AS roles,
  (SELECT count(*) FROM ops.people p WHERE p.tenant_id=$1 AND p.context_id=$2 AND p.status='active') AS people,
  (SELECT count(*) FROM community.assignments a WHERE a.tenant_id=$1 AND a.context_id=$2 AND a.status='active') AS assignments,
  (SELECT count(*) FROM community.assignments a WHERE a.tenant_id=$1 AND a.context_id=$2 AND a.status='active' AND a.can_invite) AS inviting_assignments,
  (SELECT count(*) FROM community.policies p WHERE p.tenant_id=$1 AND p.context_id=$2 AND p.status='active' AND p.effect='allow' AND p.action='invite') AS invite_policies,
  (SELECT count(*) FROM community.policies p WHERE p.tenant_id=$1 AND p.context_id=$2 AND p.status='active' AND p.effect='allow' AND p.action='reserve') AS reservation_policies,
  (SELECT count(*) FROM community.access_points p WHERE p.tenant_id=$1 AND p.context_id=$2 AND p.status='active' AND p.device_id IS NOT NULL) AS connected_access_points
`;

const requirement=(key,label,complete,detail)=>({key,label,complete,detail});
const missing=items=>items.filter(item=>!item.complete).map(item=>item.label);

export async function communityReadiness(client,session){
 requireCommunityManager(session);
 const row=(await client.query(summaryQuery,[session.tenantId,session.contextId])).rows[0]||{};
 const counts=Object.fromEntries(Object.entries(row).map(([key,value])=>[key,number(value)]));
 const core=[
  requirement('spaces','Estrutura física',counts.spaces>0,counts.spaces?`${counts.spaces} espaço(s) configurado(s)`:'Cadastre ou integre a estrutura física.'),
  requirement('roles','Tipos de pessoa',counts.roles>0,counts.roles?`${counts.roles} tipo(s) ativo(s)`:'Crie pelo menos um tipo de pessoa.'),
  requirement('people','Pessoas',counts.people>0,counts.people?`${counts.people} pessoa(s) ativa(s)`:'Cadastre as pessoas antes de criar vínculos.'),
  requirement('assignments','Vínculos',counts.assignments>0,counts.assignments?`${counts.assignments} vínculo(s) ativo(s)`:'Vincule pessoas, tipos e unidades ou espaços.')
 ];
 const visits=[...core,
  requirement('responsibles','Responsáveis autorizados',counts.inviting_assignments>0,counts.inviting_assignments?`${counts.inviting_assignments} vínculo(s) pode(m) convidar`:'Conceda o direito de convite a um vínculo autorizado.'),
  requirement('invite_policy','Política de convites',counts.invite_policies>0,counts.invite_policies?`${counts.invite_policies} regra(s) de convite`:'Crie uma regra que permita convidar para um espaço.')
 ];
 const reservations=[...core,
  requirement('reservable_spaces','Espaços reserváveis',counts.usable_spaces>0,counts.usable_spaces?`${counts.usable_spaces} espaço(s) utilizável(eis)`:'Classifique uma unidade, sala ou área comum.'),
  requirement('reservation_policy','Política de reservas',counts.reservation_policies>0,counts.reservation_policies?`${counts.reservation_policies} regra(s) de reserva`:'Crie uma regra que permita reservar o espaço.')
 ];
 return {
  counts,
  foundation:{ready:missing(core).length===0,missing:missing(core),requirements:core},
  visits:{ready:missing(visits).length===0,missing:missing(visits),requirements:visits},
  reservations:{ready:missing(reservations).length===0,missing:missing(reservations),requirements:reservations},
  physicalAccess:{ready:false,connectedPoints:counts.connected_access_points,detail:'Acesso físico permanece desativado até existir integração e homologação do equipamento. Nenhuma porta é liberada por este indicador.'}
 };
}
