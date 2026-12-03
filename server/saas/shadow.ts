import { createHash } from 'node:crypto';
import { validateState } from '../../src/core.ts';
import { canonicalJson, statement } from './storage.ts';
import type { AccountContext, CloudDatabase, Row, VerifiedIdentity } from './types.ts';
import { SaasError, UUID } from './types.ts';

const MAX_BYTES = 1024 * 1024;
export const PROTOCOL_MAPPING = 'account-legacy-v1';
export function shadowLegacyKey(identity: VerifiedIdentity) { return canonicalJson([identity.provider, identity.subject]); }
const A = '(SELECT account_id FROM scope)', U = '(SELECT user_id FROM scope)', K = '(SELECT legacy_key FROM scope)';
export const SHADOW_SCOPE = 'WITH scope AS (SELECT ? AS account_id, ? AS user_id, ? AS legacy_key)';
const mapped = `(m.hash_version='legacy-user-v1' AND p.mutation_id IS NULL AND c.request_hash=m.request_hash)
 OR (m.hash_version='account-v1' AND p.mapping_version='account-legacy-v1' AND p.legacy_key=${K}
 AND p.account_request_hash=m.request_hash AND p.revision=m.revision AND p.updated_at=m.updated_at AND c.request_hash=p.legacy_request_hash)`;
/** All joins remain scoped; a row belonging to another account cannot complete coverage. */
export function receiptCoverageSql(allowExtraCloud = false) {
  return `NOT EXISTS (SELECT 1 FROM account_mutations m LEFT JOIN account_mutation_protocols p ON p.account_id=m.account_id AND p.mutation_id=m.mutation_id
    LEFT JOIN cloud_mutations c ON c.user_id=${U} AND c.mutation_id=m.mutation_id
    WHERE m.account_id=${A} AND (c.mutation_id IS NULL OR c.revision<>m.revision OR c.updated_at<>m.updated_at OR COALESCE((${mapped}),0)<>1))
    AND NOT EXISTS (SELECT 1 FROM account_mutation_protocols p LEFT JOIN account_mutations m ON m.account_id=p.account_id AND m.mutation_id=p.mutation_id
      WHERE p.account_id=${A} AND (m.mutation_id IS NULL OR m.hash_version<>'account-v1' OR p.account_request_hash<>m.request_hash
      OR p.revision<>m.revision OR p.updated_at<>m.updated_at OR p.legacy_key<>${K} OR p.mapping_version<>'account-legacy-v1'))
    ${allowExtraCloud ? '' : `AND NOT EXISTS (SELECT 1 FROM cloud_mutations c WHERE c.user_id=${U} AND NOT EXISTS (SELECT 1 FROM account_mutations m WHERE m.account_id=${A} AND m.mutation_id=c.mutation_id))`}`;
}
export function shadowInvariantSql() {
  const equivalentCurrent = `c.revision=a.revision AND c.snapshot=a.snapshot AND c.updated_at=a.updated_at AND c.mutation_id=a.mutation_id
    AND c.request_hash=CASE WHEN m.hash_version='account-v1' THEN p.legacy_request_hash ELSE m.request_hash END AND a.request_hash=m.request_hash`;
  const equivalentHistory = 'c.revision=a.revision AND c.snapshot=a.snapshot AND c.updated_at=a.updated_at AND c.reason=a.reason';
  return `${receiptCoverageSql()}
    AND NOT EXISTS (SELECT 1 FROM account_current a LEFT JOIN account_mutations m ON m.account_id=a.account_id AND m.mutation_id=a.mutation_id
      LEFT JOIN account_mutation_protocols p ON p.account_id=m.account_id AND p.mutation_id=m.mutation_id
      WHERE a.account_id=${A} AND NOT EXISTS (SELECT 1 FROM cloud_current c WHERE c.user_id=${U} AND ${equivalentCurrent}))
    AND NOT EXISTS (SELECT 1 FROM cloud_current c WHERE c.user_id=${U} AND NOT EXISTS (SELECT 1 FROM account_current a WHERE a.account_id=${A}))
    AND NOT EXISTS (SELECT 1 FROM account_history a WHERE a.account_id=${A} AND NOT EXISTS (SELECT 1 FROM cloud_history c WHERE c.user_id=${U} AND ${equivalentHistory}))
    AND NOT EXISTS (SELECT 1 FROM cloud_history c WHERE c.user_id=${U} AND NOT EXISTS (SELECT 1 FROM account_history a WHERE a.account_id=${A} AND ${equivalentHistory}))
    AND ((SELECT count(*) FROM account_history WHERE account_id=${A})<=50 OR (NOT EXISTS(SELECT 1 FROM account_mutations WHERE account_id=${A} AND hash_version='account-v1') AND EXISTS(SELECT 1 FROM migration_ledger WHERE account_id=${A} AND migration_name='saas-account-identity-v1' AND legacy_key=${K} AND data_generation=0)))
    AND NOT EXISTS (SELECT 1 FROM account_current a WHERE a.account_id=${A} AND (
      NOT EXISTS (SELECT 1 FROM account_history h WHERE h.account_id=a.account_id AND h.revision=a.revision AND h.snapshot=a.snapshot AND h.updated_at=a.updated_at)
      OR NOT EXISTS (SELECT 1 FROM account_mutations m WHERE m.account_id=a.account_id AND m.mutation_id=a.mutation_id AND m.revision=a.revision AND m.request_hash=a.request_hash AND m.updated_at=a.updated_at)
      OR EXISTS (SELECT 1 FROM account_history h WHERE h.account_id=a.account_id AND h.revision>a.revision)
      OR EXISTS (SELECT 1 FROM account_mutations m WHERE m.account_id=a.account_id AND m.revision>a.revision)))
    AND ((SELECT count(*) FROM account_current WHERE account_id=${A})=1 OR ((SELECT count(*) FROM account_history WHERE account_id=${A})=0 AND (SELECT count(*) FROM account_mutations WHERE account_id=${A})=0))`;
}
export function shadowAssertion(db: CloudDatabase, accountId: string, identity: VerifiedIdentity, condition = '1', extra: (string | number | null)[] = []) {
  return statement(db, `${SHADOW_SCOPE} SELECT CASE WHEN NOT (${condition}) OR (${shadowInvariantSql()}) THEN 1 ELSE json('saas-shadow-invariant-failed') END AS valid`, accountId, identity.subject, shadowLegacyKey(identity), ...extra);
}
export type ShadowManifest = {
  algorithm: 'canonical-shadow-v1'; hash: string; counts: { current: number; history: number; mutations: number; protocols: number };
  legacyHash: string; projectedHash: string; accountHash: string; protocolsHash: string; generation: number;
};
function validateRow(row: Row, kind: string) {
  if (!Number.isSafeInteger(row.revision) || Number(row.revision)<1 || Number(row.revision)>=Number.MAX_SAFE_INTEGER
    || typeof row.updated_at!=='string' || !Number.isFinite(Date.parse(row.updated_at))) throw new SaasError(409,'SHADOW_DIVERGED','Uma versão não passou na verificação de integridade.');
  if (kind==='protocols') {
    if (!UUID.test(String(row.mutation_id)) || row.mapping_version!==PROTOCOL_MAPPING || !/^[a-f0-9]{64}$/.test(String(row.account_request_hash)) || !/^[a-f0-9]{64}$/.test(String(row.legacy_request_hash))) throw new SaasError(409,'SHADOW_DIVERGED','O vínculo de protocolo não passou na verificação.');
  } else {
    if (kind!=='history' && (!UUID.test(String(row.mutation_id)) || !/^[a-f0-9]{64}$/.test(String(row.request_hash)))) throw new SaasError(409,'SHADOW_DIVERGED','Um recibo não passou na verificação.');
    if (kind==='history' && !['save','migration','import','restore'].includes(String(row.reason))) throw new SaasError(409,'SHADOW_DIVERGED','Um motivo não passou na verificação.');
    if (kind!=='mutations') {
      try {
        if (typeof row.snapshot!=='string' || new TextEncoder().encode(row.snapshot).byteLength>MAX_BYTES) throw Error('size');
        const parsed:unknown=JSON.parse(row.snapshot); validateState(parsed); row.snapshot=parsed;
      } catch { throw new SaasError(409,'SHADOW_DIVERGED','Um snapshot não passou na verificação.'); }
    }
  }
}
/** Each page materializes one snapshot, or128 small immutable receipts. */
async function streamData(db: CloudDatabase, side: 'legacy'|'projected'|'native', owner: string) {
  const counts={current:0,history:0,mutations:0}, hash=createHash('sha256'); hash.update('{');
  for(const kind of ['current','history','mutations'] as const){
    if(kind!=='current')hash.update(','); hash.update(`${JSON.stringify(kind)}:[`);
    let cursor:string|number=kind==='mutations'?'':0, seen=0;
    const table=side==='legacy'?`cloud_${kind}`:`account_${kind}`, key=side==='legacy'?'user_id':'account_id';
    const ordering=kind==='mutations'?'mutation_id':'revision';
    const snap=`CASE WHEN length(CAST(t.snapshot AS BLOB))<=${MAX_BYTES} THEN t.snapshot ELSE NULL END AS snapshot`;
    let fields=kind==='current'?`t.revision,${snap},t.updated_at,t.mutation_id,t.request_hash`:kind==='history'?`t.revision,${snap},t.updated_at,t.reason`:'t.mutation_id,t.request_hash,t.revision,t.updated_at';
    let joins='';
    if(side==='native'&&kind==='mutations')fields+=',t.hash_version';
    if(side==='projected'&&kind!=='history'){
      joins=kind==='current'?' LEFT JOIN account_mutations m ON m.account_id=t.account_id AND m.mutation_id=t.mutation_id':'';
      const receipt=kind==='current'?'m':'t';
      joins+=` LEFT JOIN account_mutation_protocols p ON p.account_id=${receipt}.account_id AND p.mutation_id=${receipt}.mutation_id`;
      fields=fields.replace('t.request_hash',`CASE WHEN ${receipt}.hash_version='account-v1' THEN p.legacy_request_hash ELSE ${receipt}.request_hash END AS request_hash`);
    }
    while(true){
      const rows=await statement(db,`SELECT ${fields} FROM ${table} t${joins} WHERE t.${key}=? AND t.${ordering}>? ORDER BY t.${ordering} LIMIT ?`,owner,cursor,kind==='mutations'?128:1).all<Row>();
      if(!rows.success)throw new SaasError(503,'STORAGE_UNAVAILABLE','A leitura não foi confirmada.');
      if(!rows.results.length)break;
      for(const row of rows.results){ validateRow(row,kind); if(seen++)hash.update(','); hash.update(canonicalJson(row));cursor=kind==='mutations'?String(row.mutation_id):Number(row.revision); }
      if(rows.results.length<(kind==='mutations'?128:1))break;
    }
    counts[kind]=seen;hash.update(']');
  }
  hash.update('}');return{hash:hash.digest('hex'),counts};
}
export async function shadowManifest(db: CloudDatabase, identity: VerifiedIdentity, account: AccountContext, generation: number): Promise<ShadowManifest> {
  const args=[account.accountId,identity.subject,shadowLegacyKey(identity)];
  const coverage=await statement(db,`${SHADOW_SCOPE} SELECT CASE WHEN ${shadowInvariantSql()} THEN 1 ELSE 0 END AS valid`,...args).first<Row>();
  if(coverage?.valid!==1)throw new SaasError(409,'SHADOW_DIVERGED','A sombra não corresponde à conta. Preserve ambos os estados.');
  const legacy=await streamData(db,'legacy',identity.subject),projected=await streamData(db,'projected',account.accountId),native=await streamData(db,'native',account.accountId);
  const protocolHash=createHash('sha256');protocolHash.update('[');let cursor='',seen=0;
  while(true){
    const rows=await statement(db,'SELECT * FROM account_mutation_protocols WHERE account_id=? AND mutation_id>? ORDER BY mutation_id LIMIT 128',account.accountId,cursor).all<Row>();
    for(const row of rows.results){validateRow(row,'protocols');if(seen++)protocolHash.update(',');protocolHash.update(canonicalJson(row));cursor=String(row.mutation_id);}
    if(rows.results.length<128)break;
  }
  protocolHash.update(']');
  if(legacy.hash!==projected.hash || canonicalJson(legacy.counts)!==canonicalJson(projected.counts))throw new SaasError(409,'SHADOW_DIVERGED','A sombra mudou durante a verificação.');
  return{algorithm:'canonical-shadow-v1',hash:legacy.hash,counts:{...native.counts,protocols:seen},legacyHash:legacy.hash,projectedHash:projected.hash,accountHash:native.hash,protocolsHash:protocolHash.digest('hex'),generation};
}
