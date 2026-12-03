import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,readFile,writeFile,lstat,readdir,rm,statfs,realpath,chmod} from 'node:fs/promises';
import {writeFileSync} from 'node:fs';
import {join,resolve,sep,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn,execFile,execFileSync} from 'node:child_process';
import {promisify} from 'node:util';

export const PACKAGE=fileURLToPath(new URL('../../../',import.meta.url));
export const BASE=join(PACKAGE,'qa/saas-01-h6-capacity-checkpoint');
export const RELEASE='b43c80cc735d67ce1bdc7a806b450d8db36b0e8fc935152eb7f9b20633e2a338';
export const PLAN_SHA='e646ceedc043635c95b0b4f4444a909137eb03fc91073ea074434c99f5e52d3f';
export const REVIEW_SHA='f1b89d13c4bed0fad5aa31f271b8229e1e7e6f9346aa77033d96d3e90f9c629f';
export const ATTEMPT_ID='H6-P3-capacity-01';
export const G3_GATE_FILE='g3-p3-review.json';
export const SOURCE_REVIEW_FILE='g3-p3-source-review.json';
export const FREEZE_FILE='freeze-p3-01.json';
export const REVIEW_INPUTS=Object.freeze({"G0":"qa/saas-01-h6-capacity-checkpoint/g0-header-sensor-v2-review.json","G1":"qa/saas-01-h6-capacity-checkpoint/g1-header-sensor-v2-review.json","P0":"qa/saas-01-h6-capacity-checkpoint/p0-headerfix-04-result-review.json","P1":"qa/saas-01-h6-capacity-checkpoint/p1-headerfix-04-result-review.json","P2":"qa/saas-01-h6-capacity-checkpoint/p2-headerfix-04-result-review.json","G2Architecture":"qa/saas-01-h6-capacity-checkpoint/g2-capacity-architecture-review.json","G2Budget":"qa/saas-01-h6-capacity-checkpoint/g2-budget-review.json"});
export const PREREQUISITES=Object.freeze({"P0":{"receipt":"qa/saas-01-h6-capacity-checkpoint/dev/pass-H6-P0-headerfix-04-P0-a0ee41502f499d1fa7dc969553bf6409111a2ed0657529667189c5c53c976c6d.json","review":"qa/saas-01-h6-capacity-checkpoint/p0-headerfix-04-result-review.json","result":"qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P0-1792554865321-4a842fed/result.json","terminal":"qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P0-1792554865321-4a842fed/terminal.json","directory":"qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P0-1792554865321-4a842fed"},"P1":{"receipt":"qa/saas-01-h6-capacity-checkpoint/dev/pass-H6-P0-headerfix-04-P1-a0ee41502f499d1fa7dc969553bf6409111a2ed0657529667189c5c53c976c6d.json","review":"qa/saas-01-h6-capacity-checkpoint/p1-headerfix-04-result-review.json","result":"qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P1-1792555186839-f4d203eb/result.json","terminal":"qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P1-1792555186839-f4d203eb/terminal.json","directory":"qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P1-1792555186839-f4d203eb"},"P2":{"receipt":"qa/saas-01-h6-capacity-checkpoint/dev/pass-H6-P0-headerfix-04-P2-a0ee41502f499d1fa7dc969553bf6409111a2ed0657529667189c5c53c976c6d.json","review":"qa/saas-01-h6-capacity-checkpoint/p2-headerfix-04-result-review.json","result":"qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P2-1792555601196-b0a8f960/result.json","terminal":"qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P2-1792555601196-b0a8f960/terminal.json","directory":"qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P2-1792555601196-b0a8f960"}});
const SOCKET_CONTRACT=Object.freeze({platform:'darwin',fieldBytes:104,maxPathBytes:96,header:'/Library/Developer/CommandLineTools/SDKs/MacOSX.sdk/usr/include/sys/un.h',headerSha256:'a733cb89955ef81312f4bc3a42002c6cc873e27381eb43656c7158ef9a433c24'});
export const PHASES=Object.freeze(['P3']); // Separate executor; pilot phases are never admitted.
export const LIMITS=Object.freeze({phaseMs:180000,workMs:165000,termGraceMs:10000,cleanupReserveMs:5000,sampleMs:250,maxSamples:800,diskBytes:1369344000,rssBytes:1571209216,initialFreeDiskBytes:2738688000,maxDiskEntries:20000});
export const SOURCE_PATHS=Object.freeze(["tests/helpers/saas-hosted-runtime.mjs","tests/helpers/saas-hosted-v1-fixtures.mjs","tests/helpers/saas-hosted-provider-fixture.mjs","tests/saas-hosted-h6-capacity.runtime.ts","qa/saas-01-h6-capacity-checkpoint/dev/run-phase.mjs","src/core.ts","drizzle/0000_brainy_falcon.sql","drizzle/0001_keen_bug.sql","drizzle/0002_last_gauntlet.sql","package.json","package-lock.json","qa/SAAS-01-H6-VOLUME-PLAN.md","qa/saas-01-h6-capacity-checkpoint/plan-review.json","qa/saas-01-h6-observer-checkpoint/qa-result-review.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P0-1792554865321-4a842fed/sources.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P0-1792554865321-4a842fed/result.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P0-1792554865321-4a842fed/measurements.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P0-1792554865321-4a842fed/child-process.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P0-1792554865321-4a842fed/resources.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P0-1792554865321-4a842fed/command.log","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P0-1792554865321-4a842fed/context.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P0-1792554865321-4a842fed/socket-path-budget.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P0-1792554865321-4a842fed/terminal.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P0-1792554865321-4a842fed/process.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P0-1792554865321-4a842fed/invocation.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P0-1792554865321-4a842fed/runtime-ownership.json","qa/saas-01-h6-capacity-checkpoint/dev/pass-H6-P0-headerfix-04-P0-a0ee41502f499d1fa7dc969553bf6409111a2ed0657529667189c5c53c976c6d.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P1-1792555186839-f4d203eb/sources.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P1-1792555186839-f4d203eb/result.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P1-1792555186839-f4d203eb/measurements.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P1-1792555186839-f4d203eb/child-process.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P1-1792555186839-f4d203eb/resources.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P1-1792555186839-f4d203eb/command.log","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P1-1792555186839-f4d203eb/context.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P1-1792555186839-f4d203eb/socket-path-budget.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P1-1792555186839-f4d203eb/terminal.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P1-1792555186839-f4d203eb/process.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P1-1792555186839-f4d203eb/invocation.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P1-1792555186839-f4d203eb/runtime-ownership.json","qa/saas-01-h6-capacity-checkpoint/dev/pass-H6-P0-headerfix-04-P1-a0ee41502f499d1fa7dc969553bf6409111a2ed0657529667189c5c53c976c6d.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P2-1792555601196-b0a8f960/sources.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P2-1792555601196-b0a8f960/result.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P2-1792555601196-b0a8f960/measurements.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P2-1792555601196-b0a8f960/budget-proposal.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P2-1792555601196-b0a8f960/child-process.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P2-1792555601196-b0a8f960/resources.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P2-1792555601196-b0a8f960/command.log","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P2-1792555601196-b0a8f960/context.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P2-1792555601196-b0a8f960/socket-path-budget.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P2-1792555601196-b0a8f960/terminal.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P2-1792555601196-b0a8f960/process.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P2-1792555601196-b0a8f960/invocation.json","qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P0-headerfix-04-P2-1792555601196-b0a8f960/runtime-ownership.json","qa/saas-01-h6-capacity-checkpoint/dev/pass-H6-P0-headerfix-04-P2-a0ee41502f499d1fa7dc969553bf6409111a2ed0657529667189c5c53c976c6d.json","qa/saas-01-h6-capacity-checkpoint/g0-header-sensor-v2-review.json","qa/saas-01-h6-capacity-checkpoint/g1-header-sensor-v2-review.json","qa/saas-01-h6-capacity-checkpoint/p0-headerfix-04-result-review.json","qa/saas-01-h6-capacity-checkpoint/p1-headerfix-04-result-review.json","qa/saas-01-h6-capacity-checkpoint/p2-headerfix-04-result-review.json","qa/saas-01-h6-capacity-checkpoint/g2-capacity-architecture-review.json","qa/saas-01-h6-capacity-checkpoint/g2-budget-review.json","qa/saas-01-h6-capacity-checkpoint/dev/freeze-header-sensor-04.json","tests/saas-hosted-h6-maximum.runtime.ts","qa/saas-01-h6-capacity-checkpoint/dev/run-p3.mjs","dist/client/.assetsignore","dist/client/.vite/manifest.json","dist/client/_headers","dist/client/_next/static/b1c8624b-c024-4945-8f7b-7043a0d7368a/_buildManifest.js","dist/client/_next/static/b1c8624b-c024-4945-8f7b-7043a0d7368a/_ssgManifest.js","dist/client/_next/static/chunks/framework-5hhgsyNd.js","dist/client/_next/static/chunks/index-Dn97k3EH.js","dist/client/_next/static/chunks/layout-segment-context-DAimun9V.js","dist/client/_next/static/chunks/rolldown-runtime-hePW80VL.js","dist/client/_next/static/chunks/vinext-DMsjkZ6_.js","dist/client/assets/browser-BC_53R6d.js","dist/client/assets/browser-DBlIoDbu.css","dist/client/icon-192.png","dist/client/icon-512.png","dist/client/icon.svg","dist/client/manifest.webmanifest","dist/client/sw.js","dist/client/vinext-client-entry-manifest.json","dist/server/.vite/manifest.json","dist/server/BUILD_ID","dist/server/RSC_BUILD_ID","dist/server/__vinext_action_owner_manifest.js","dist/server/__vinext_cacheability_manifest.js","dist/server/__vinext_cacheability_request_projection.js","dist/server/__vinext_pregenerated_concrete_paths.js","dist/server/__vite_rsc_assets_manifest.js","dist/server/_next/static/api-FlcBaZqB.js","dist/server/_next/static/app-elements-CH-XdFGJ.js","dist/server/_next/static/app-page-cache-DlU3UyeP.js","dist/server/_next/static/app-page-cache-finalizer-DZyEbptF.js","dist/server/_next/static/app-page-cache-render-DV8-Dk4A.js","dist/server/_next/static/app-page-execution-CfpdGVBw.js","dist/server/_next/static/app-page-tracing-DisCeCYq.js","dist/server/_next/static/app-prerender-endpoints-CIRdCX4c.js","dist/server/_next/static/app-prerender-static-params-Nuf6aJsb.js","dist/server/_next/static/app-route-handler-dispatch-C2FYNYMM.js","dist/server/_next/static/app-rsc-response-stage-DBIhCXwB.js","dist/server/_next/static/app-static-generation-BX8cz43B.js","dist/server/_next/static/artifact-compatibility-CCPKswJZ.js","dist/server/_next/static/cache-handler-CRQSZQjA.js","dist/server/_next/static/cacheability-limits-BTpP4ZoO.js","dist/server/_next/static/cacheability-request-B1mVU-qF.js","dist/server/_next/static/capabilities-BkQkoAbe.js","dist/server/_next/static/chatgpt-auth-BW02Kvqz.js","dist/server/_next/static/client-trace-metadata-DUR2PiYt.js","dist/server/_next/static/cloud-B-ZHTBRn.js","dist/server/_next/static/config-headers-CTFfzhVw.js","dist/server/_next/static/db-N4Jo5A7e.js","dist/server/_next/static/fetch-cache-Cfnifxs-.js","dist/server/_next/static/framework~index-BBXx2WIk.js","dist/server/_next/static/framework~index~app-route-handler-dispatch-C-YV2Ejp.js","dist/server/_next/static/framework~index~layout~app-route-handler-dispatch~app-page-cache~app-page-cache-render-CxumYl6a.js","dist/server/_next/static/framework~index~route~route~route~layout~route~route~route~route~route~route~route~route~ap~luk3kx1w-BO2z_WaE.js","dist/server/_next/static/headers-BNERMBie.js","dist/server/_next/static/headers-DWSw0H6C.js","dist/server/_next/static/implicit-tags-D57S8wns.js","dist/server/_next/static/isr-cache-Cja0VEzB.js","dist/server/_next/static/isr-decision-CaKhOcku.js","dist/server/_next/static/middleware-response-headers-DaeBeJfY.js","dist/server/_next/static/navigation-context-state-fiW9Yxkp.js","dist/server/_next/static/navigation.react-server-C1jUuAqJ.js","dist/server/_next/static/prerender-work-unit-setup-zwnp4Szf.js","dist/server/_next/static/request-context-dQQBC7pu.js","dist/server/_next/static/request-pipeline-DD4VrgvF.js","dist/server/_next/static/response-stage-policy-YYmTv9TE.js","dist/server/_next/static/rolldown-runtime-hePW80VL.js","dist/server/_next/static/root-params-pGHTjmEa.js","dist/server/_next/static/route-0-RLBDLS.js","dist/server/_next/static/route-BP1gfxVN.js","dist/server/_next/static/route-Bw4LjOwa.js","dist/server/_next/static/route-BzemIMq8.js","dist/server/_next/static/route-C5mbrHwD.js","dist/server/_next/static/route-C6R5QLLt.js","dist/server/_next/static/route-CBt5i_5X.js","dist/server/_next/static/route-CGmewpCe.js","dist/server/_next/static/route-COwVMYLp.js","dist/server/_next/static/route-Ce0LlN3N.js","dist/server/_next/static/route-DXZWZsvx.js","dist/server/_next/static/route-Dx0blpIJ.js","dist/server/_next/static/route-_Z3-dRFb.js","dist/server/_next/static/rsc-completion-metadata-Bjj-o6HH.js","dist/server/_next/static/service-CcRtDxys.js","dist/server/_next/static/service-D-TuPOgo.js","dist/server/_next/static/text-stream-pbFRnyyP.js","dist/server/_next/static/work-unit-async-storage-BZHkgPp7.js","dist/server/_next/static/worker-prerender-discovery-BgEbgA4A.js","dist/server/index.js","dist/server/ssr/__vite_rsc_assets_manifest.js","dist/server/ssr/_next/static/app-prefetch-fetch-queue-B4trrMc7.js","dist/server/ssr/_next/static/app-router-scroll-DZ5YyCHL.js","dist/server/ssr/_next/static/client-page-root-Deih3qwX.js","dist/server/ssr/_next/static/error-boundary-1u9qxGRa.js","dist/server/ssr/_next/static/layout-segment-context-CkFizyOa.js","dist/server/ssr/_next/static/react-Dy4OnCZg.js","dist/server/ssr/_next/static/static.edge-CnfaGszC.js","dist/server/ssr/_next/static/streamed-icons-CaMDVKAb.js","dist/server/ssr/index.js","dist/server/ssr/vinext-client-assets.js","dist/server/vinext-client-assets.js","dist/server/vinext-externals.json","dist/server/vinext-server.json","dist/server/wrangler.json","drizzle/meta/0000_snapshot.json","drizzle/meta/0001_snapshot.json","drizzle/meta/0002_snapshot.json","drizzle/meta/_journal.json"]);
const execFileAsync=promisify(execFile);
export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export const json=async path=>{assert.equal((await lstat(path)).isSymbolicLink(),false);return JSON.parse(await readFile(path,'utf8'));};
export const persist=async(path,value)=>writeFile(path,JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const within=(root,path)=>path.startsWith(root+sep)&&path!==root;

export async function checkedGate(phase,attemptId,claimOwner=null){
 assert.equal(phase,'P3');assert.equal(attemptId,ATTEMPT_ID);
 const freezeBytes=await readFile(join(BASE,'dev',FREEZE_FILE)),freeze=JSON.parse(freezeBytes),freezeSha256=sha(freezeBytes);
 assert.equal(freeze.attemptId,ATTEMPT_ID);assert.equal(freeze.gateFile,G3_GATE_FILE);assert.equal(freeze.artifactManifest,RELEASE);assert.deepEqual(freeze.budgets,LIMITS);
 assert.deepEqual(Object.keys(freeze.sourceHashes).sort(),[...SOURCE_PATHS].sort());
 for(const path of SOURCE_PATHS)assert.equal(sha(await readFile(join(PACKAGE,path))),freeze.sourceHashes[path],'Frozen P3 input changed');
 assert.equal(freeze.sourceHashes['qa/SAAS-01-H6-VOLUME-PLAN.md'],PLAN_SHA);
 assert.equal(freeze.sourceHashes['qa/saas-01-h6-capacity-checkpoint/g2-capacity-architecture-review.json'],'79337f484ad5456bf946fada3b67af25e179add8d6242a42efb639e81c43c78a');
 assert.equal(freeze.sourceHashes['qa/saas-01-h6-capacity-checkpoint/g2-budget-review.json'],'c8a4d16b14e227a7fc0c6222ccf194060ba94d0e23c8a3659dcb609f5601459c');
 assert.equal(freeze.sourceHashes['qa/saas-01-h6-capacity-checkpoint/p2-headerfix-04-result-review.json'],'05ccb3a16d277ee41a35b18e7a10c632b443b9f7a3ca623dafc0f973ba752eb5');
 const reviewHashes=Object.fromEntries(Object.entries(REVIEW_INPUTS).map(([key,path])=>[key,freeze.sourceHashes[path]]));
 const g0=await json(join(PACKAGE,REVIEW_INPUTS.G0)),g1=await json(join(PACKAGE,REVIEW_INPUTS.G1));
 assert.equal(g0.verdict,'APPROVED');assert.equal(g0.attemptId,'H6-P0-headerfix-04');assert.deepEqual(g0.allowedPhases,['P0','P1']);
 assert.equal(g1.verdict,'APPROVED');assert.equal(g1.attemptId,g0.attemptId);assert.equal(g1.g0ReviewSha256,reviewHashes.G0);assert.equal(g1.freezeSha256,g0.freezeSha256);assert.deepEqual(g1.allowedPhases,['P2']);
 const prerequisiteResultHashes={};
 for(const [prior,paths]of Object.entries(PREREQUISITES)){
  const receipt=await json(join(PACKAGE,paths.receipt)),result=await json(join(PACKAGE,paths.result)),terminal=await json(join(PACKAGE,paths.terminal)),review=await json(join(PACKAGE,paths.review));
  assert.equal(receipt.phase,prior);assert.equal(receipt.attemptId,g0.attemptId);assert.equal(receipt.g0ReviewSha256,reviewHashes.G0);assert.equal(receipt.freezeSha256,g0.freezeSha256);
  assert.equal(receipt.resultSha256,freeze.sourceHashes[paths.result]);assert.equal(receipt.terminalSha256,freeze.sourceHashes[paths.terminal]);
  for(const value of [result,terminal]){assert.equal(value.phase,prior);assert.equal(value.attemptId,g0.attemptId);assert.equal(value.freezeSha256,g0.freezeSha256);assert.equal(value.g0ReviewSha256,reviewHashes.G0);}
  assert.equal(result.status,'PASS');assert.equal(terminal.exitCode,0);assert.equal(terminal.inventoryVerification,'VERIFIED');assert.deepEqual(terminal.remainingOwned,[]);assert.equal(terminal.temporaryDirectoryRemoved,true);assert.equal(terminal.fixtureLifecycle,'CLOSED');assert.equal(review.verdict,'APPROVED');
  for(const name of ['hard-deadline.json','finalization-status.json','terminal-minimum.json'])await lstat(join(PACKAGE,paths.directory,name)).then(()=>assert.fail('Failed prerequisite finalization'),error=>{if(error.code!=='ENOENT')throw error;});
  prerequisiteResultHashes[prior]=receipt.resultSha256;
 }
 assert.deepEqual(g1.resultHashes,{P0:prerequisiteResultHashes.P0,P1:prerequisiteResultHashes.P1});
 const architecture=await json(join(PACKAGE,REVIEW_INPUTS.G2Architecture)),budget=await json(join(PACKAGE,REVIEW_INPUTS.G2Budget));
 assert.equal(architecture.verdict,'APPROVE_BUDGET_WITH_IMPLEMENTATION_GUARDS');assert.equal(budget.verdict,'APPROVED_NUMERIC_BUDGET_WITH_GUARDS');
 assert.equal(budget.approvedNumericBudgets.diskBytes,LIMITS.diskBytes);assert.equal(budget.approvedNumericBudgets.sampledAggregateRssBytes,LIMITS.rssBytes);assert.equal(budget.approvedNumericBudgets.requiredInitialFreeDiskBytes,LIMITS.initialFreeDiskBytes);
 const sourceReviewBytes=await readFile(join(BASE,SOURCE_REVIEW_FILE)),sourceReview=JSON.parse(sourceReviewBytes);
 assert.equal(sourceReview.verdict,'APPROVED');assert.equal(sourceReview.attemptId,ATTEMPT_ID);assert.equal(sourceReview.freezeSha256,freezeSha256);
 const gateBytes=await readFile(join(BASE,G3_GATE_FILE)),g3=JSON.parse(gateBytes),g3Sha256=sha(gateBytes);
 assert.equal(g3.gate,'G3');assert.equal(g3.verdict,'APPROVED');assert.equal(g3.attemptId,ATTEMPT_ID);assert.equal(g3.freezeSha256,freezeSha256);assert.deepEqual(g3.allowedPhases,['P3']);assert.equal(g3.maximumInvocations,1);assert.equal(g3.retries,0);
 assert.deepEqual(g3.budgets,LIMITS);assert.deepEqual(g3.reviewHashes,reviewHashes);assert.deepEqual(g3.prerequisiteResultHashes,prerequisiteResultHashes);assert.equal(g3.sourceReviewSha256,sha(sourceReviewBytes));
 const claimPath=join(BASE,'dev',`claim-${ATTEMPT_ID}.json`);
 if(claimOwner===null)await lstat(claimPath).then(()=>assert.fail('P3 attempt already consumed'),error=>{if(error.code!=='ENOENT')throw error;});
 else{const claim=await json(claimPath);assert.equal(claim.runnerPid,claimOwner.runnerPid);assert.equal(claim.output,claimOwner.output);assert.equal(claim.attemptId,ATTEMPT_ID);assert.equal(claim.g3ReviewSha256,g3Sha256);assert.equal(claim.freezeSha256,freezeSha256);}
 return {freeze,freezeSha256,g3Sha256,attemptId:ATTEMPT_ID,reviewHashes,prerequisiteResultHashes};
}

export async function checkFreeDisk(context){
 const data=await statfs(context.tempParent),availableBytes=Number(data.bavail)*Number(data.bsize);
 assert.ok(Number.isSafeInteger(availableBytes)&&availableBytes>=LIMITS.initialFreeDiskBytes,'P3 initial free disk unavailable');
 return {at:Date.now(),availableBytes,requiredBytes:LIMITS.initialFreeDiskBytes,reserved:false};
}

export function systemErrorDescriptor(error){
 const own=key=>{try{return error!==null&&(typeof error==='object'||typeof error==='function')?Object.getOwnPropertyDescriptor(error,key)?.value:undefined;}catch{return undefined;}};
 const codes=['EADDRINUSE','EADDRNOTAVAIL','EACCES','EPERM','EINVAL','ENAMETOOLONG','ENOENT','ENOMEM','EMFILE','ENFILE','EEXIST','ENOSPC','EISDIR','ENOTDIR','ENOTSOCK','ENOSYS','ECANCELED','EBADF','EIO','EROFS','EPIPE','ECONNRESET','ECONNREFUSED','ETIMEDOUT','ERR_ASSERTION','ERR_SERVER_NOT_RUNNING','ERR_INVALID_ARG_TYPE','ERR_INVALID_ARG_VALUE','ERR_IPC_CHANNEL_CLOSED','ERR_STREAM_DESTROYED','ERR_SOCKET_CLOSED'];
 const syscalls=['listen','bind','connect','accept','open','close','read','write','stat','lstat','fstat','realpath','unlink','mkdir','rmdir','rename','spawn','kill','readlink','scandir','socket','shutdown','fsync','getaddrinfo'];
 const names=['Error','TypeError','RangeError','AssertionError','AggregateError'];
 const name=names.includes(own('name'))?own('name'):error instanceof TypeError?'TypeError':error instanceof RangeError?'RangeError':error instanceof assert.AssertionError?'AssertionError':error instanceof Error?'Error':null;
 const rawPath=typeof own('path')==='string'?own('path'):typeof own('address')==='string'&&own('address').startsWith('/')?own('address'):null;
 const pathBytes=rawPath===null?null:rawPath.length<=16384?Buffer.byteLength(rawPath):null;
 const safeBase=rawPath!==null&&rawPath.length<=16384?basename(rawPath):own('pathBasename');
 return {name,code:codes.includes(own('code'))?own('code'):null,errno:Number.isSafeInteger(own('errno'))&&Math.abs(own('errno'))<=65536?own('errno'):null,syscall:syscalls.includes(own('syscall'))?own('syscall'):null,pathBasename:safeBase==='control.sock'?'control.sock':safeBase===null||safeBase===undefined?null:'OTHER',pathBytes:pathBytes??(Number.isSafeInteger(own('pathBytes'))&&own('pathBytes')>=0&&own('pathBytes')<=65536?own('pathBytes'):null),pathOverLimit:(rawPath!==null&&rawPath.length>16384)||own('pathOverLimit')===true};
}
export const ASSERTION_STAGES=Object.freeze({PHASE_CONTRACT:'PHASE',REQUEST_DEADLINE:'HTTP_SEQUENCE',WINDOW_HEADROOM:'RATE_WINDOW',WINDOW_REQUEST:'RATE_WINDOW',WINDOW_FINAL:'RATE_WINDOW',REQUEST_SEQUENCE_NEXT:'HTTP_SEQUENCE',REQUEST_SEQUENCE_MATCH:'HTTP_SEQUENCE',REQUEST_COUNT_FINAL:'HTTP_SEQUENCE',REQUEST_SEQUENCE_FINAL:'HTTP_SEQUENCE',REQUEST_WIRE_BYTES:'BODY_CONTRACT',HTTP_STATUS:'HTTP_STATUS',HTTP_CONTENT_TYPE:'HTTP_CONTENT_TYPE',HTTP_CACHE_SYNTAX:'HTTP_CACHE',HTTP_CACHE_PROTECTION:'HTTP_CACHE',HTTP_JSON_DECODE:'HTTP_JSON_DECODE',BODY_HEALTH:'BODY_CONTRACT',BODY_ACCOUNT:'BODY_CONTRACT',BODY_SNAPSHOT_INITIAL:'BODY_CONTRACT',BODY_ACCOUNT_DISTINCT:'BODY_CONTRACT',BODY_SAVE_RESPONSE:'BODY_CONTRACT',BODY_OVERSIZED_RESPONSE:'BODY_CONTRACT',FINANCIAL_INTEGRITY:'OBSERVER_CONTRACT',OPERATIONAL_INTEGRITY:'OBSERVER_CONTRACT',RESOURCE_OBSERVATION:'RESOURCE',FIXTURE_CLEANUP:'CLEANUP',REPLAY_BODY_EXACT:'BODY_CONTRACT',BODY_REPLAY:'BODY_CONTRACT',BODY_CONFLICT:'BODY_CONTRACT',PAIR_RESULTS:'BODY_CONTRACT',RETENTION:'OBSERVER_CONTRACT',REPLAY_NO_WRITE:'OBSERVER_CONTRACT',ISOLATION:'OBSERVER_CONTRACT',FRESH_BASELINE:'OBSERVER_CONTRACT',RESOURCE_BUDGET:'RESOURCE'});
const PHASE_STAGES=Object.freeze(['STARTUP','BOOTSTRAP','SEQUENTIAL','REPLAY','SAME_A','CROSS_ACCOUNT','FINAL_INTEGRITY','CLEANUP']);
export function assertionAttribution(value){
 const id=typeof value?.assertionId==='string'&&Object.hasOwn(ASSERTION_STAGES,value.assertionId)?value.assertionId:null;
 return {stage:PHASE_STAGES.includes(value?.stage)?value.stage:'UNKNOWN',operationIndex:Number.isSafeInteger(value?.operationIndex)&&value.operationIndex>=0&&value.operationIndex<=51?value.operationIndex:null,assertionId:id,assertionStage:id?ASSERTION_STAGES[id]:null};
}
function safeFrames(stack){
 if(typeof stack!=='string'||stack.length>65536)return [];
 const allowed=['tests/helpers/saas-hosted-runtime.mjs','tests/saas-hosted-h6-maximum.runtime.ts','qa/saas-01-h6-capacity-checkpoint/dev/run-p3.mjs'];
 return stack.split('\n').filter(line=>/^\s*at /.test(line)).flatMap(line=>{
  const location=line.match(/([^\s()]+):(\d{1,7}):(\d{1,7})\)?$/);if(!location)return [];
  const file=allowed.find(path=>location[1]===path||location[1].endsWith('/'+path))??(/^node:[a-z_/-]{1,80}$/.test(location[1])?location[1]:null);
  return file?[`at ${file}:${location[2]}:${location[3]}`]:[];
 }).slice(0,12);
}
export function assertionMarkerFrames(exclude){
 const marker=new Error();Error.captureStackTrace(marker,exclude);
 return safeFrames(marker.stack); // Only this newly owned marker is materialized; it has no assertion payload/message.
}
export function systemErrorFrames(error,markerFrames=[]){
 if(error instanceof assert.AssertionError)return safeFrames(markerFrames.join('\n'));
 if(!(error instanceof Error))return [];
 return safeFrames(Object.getOwnPropertyDescriptor(error,'stack')?.value);
}

async function socketContract(){
 assert.equal(process.platform,SOCKET_CONTRACT.platform,'Socket budget has only been reviewed for Darwin');
 const header=await readFile(SOCKET_CONTRACT.header);assert.equal(sha(header),SOCKET_CONTRACT.headerSha256);assert.match(header.toString(),/char\s+sun_path\[104\]/);
 return {platform:process.platform,sunPathFieldBytes:SOCKET_CONTRACT.fieldBytes,conservativePathLimitBytes:SOCKET_CONTRACT.maxPathBytes,nulBytes:1,headerSha256:sha(header)};
}
function checkSocketBytes(path){const bytes=Buffer.byteLength(path);assert.ok(bytes<=SOCKET_CONTRACT.maxPathBytes&&bytes+1<=SOCKET_CONTRACT.fieldBytes,'Private QA socket path exceeds reviewed budget');return bytes;}
export async function observeRuntimeSocket(context,runDir){
 const root=await realpath(context.tempParent),directory=await realpath(runDir);assert.ok(within(root,directory));assert.match(basename(directory),/^folego-hosted-[A-Za-z0-9]{6}$/);
 const socket=join(directory,'control.sock');assert.equal((await lstat(socket)).isSocket(),true);
 return {...context.socketBudget,actualResolvedSocketBytes:checkSocketBytes(socket),basename:'control.sock',socketObserved:true,actualSocketObserved:true};
}

const PS_COLUMNS='pid=,ppid=,pgid=,rss=,lstart=,stat=,comm=';
function parseInventory(stdout,ownerRoot=process.pid,probePid=null){
 const rows=stdout.split('\n').filter(Boolean).map(line=>{const fields=line.trim().split(/\s+/);assert.ok(fields.length>=11,'Unexpected ps columns');return {pid:Number(fields[0]),ppid:Number(fields[1]),pgid:Number(fields[2]),rssBytes:Number(fields[3])*1024,birth:fields.slice(4,9).join(' '),state:fields[9],executable:fields.slice(10).join(' ')};});
 const normalized=executable=>{const leaf=basename(executable.trim());return /^\([^()]+\)$/.test(leaf)?basename(leaf.slice(1,-1)):leaf;};
 const owned=new Set(descendants(rows,ownerRoot).map(row=>row.pid)),excluded=rows.filter(row=>owned.has(row.pid)&&normalized(row.executable)==='ps');
 const filtered=rows.filter(row=>!excluded.includes(row));
 Object.defineProperty(filtered,'psFilter',{value:{applied:true,excludedCount:excluded.length,observerPsProcessExcluded:excluded.some(row=>row.pid===probePid)}});return filtered;
}
export async function processInventory(ownerRoot=process.pid){
 const pending=execFileAsync('ps',['-axo',PS_COLUMNS],{maxBuffer:2*1024*1024,timeout:1000}),probePid=pending.child.pid;
 const {stdout}=await pending;return parseInventory(stdout,ownerRoot,probePid);
}
export function descendants(rows,root){
 const selected=new Set([root]);let changed=true;while(changed){changed=false;for(const row of rows)if(selected.has(row.ppid)&&!selected.has(row.pid)){selected.add(row.pid);changed=true;}}
 return rows.filter(row=>selected.has(row.pid));
}
export async function diskUsage(root){
 const pending=[root];let apparentBytes=0,allocatedBytes=0,entries=0;
 while(pending.length){const path=pending.pop(),stat=await lstat(path);
  assert.ok(++entries<=LIMITS.maxDiskEntries,'Disk inventory finite bound exceeded');assert.equal(stat.isSymbolicLink(),false,'Owned runtime symlink is unsupported');allocatedBytes+=Number(stat.blocks??0)*512;
  if(stat.isDirectory())for(const name of await readdir(path))pending.push(join(path,name));else if(stat.isFile())apparentBytes+=stat.size;
 }
 return {apparentBytes,allocatedBytes,entries,nonAtomicFilesystemSample:true};
}
export async function resources(context,runDir){
 const root=await realpath(context.tempParent),target=await realpath(runDir);assert.ok(within(root,target));
 const [disk,rows]=await Promise.all([diskUsage(target),processInventory(context.runnerPid)]),owned=descendants(rows,context.runnerPid),rssBytes=owned.reduce((n,row)=>n+row.rssBytes,0);
 assert.ok(Math.max(disk.apparentBytes,disk.allocatedBytes)<=LIMITS.diskBytes,'P3 local disk ceiling exceeded');assert.ok(rssBytes<=LIMITS.rssBytes,'P3 sampled RSS ceiling exceeded');
 return {at:Date.now(),disk,rss:{nodePid:process.pid,nodeBytes:process.memoryUsage().rss,ownedSumBytes:rssBytes,processes:owned},sampledOnly:true,observerPsFilterApplied:rows.psFilter.applied,observerPsExcludedCount:rows.psFilter.excludedCount,observerPsProcessExcluded:rows.psFilter.observerPsProcessExcluded};
}
export async function childContext(phase){
 const context=await json(process.env.FOLEGO_H6_CONTEXT??'');assert.equal(context.phase,phase);assert.equal(context.runnerPid,process.ppid);assert.ok(Date.now()<context.workDeadlineAt);
 assert.ok(within(join(BASE,'dev/runs'),context.output));assert.equal(context.attemptId,ATTEMPT_ID);assert.equal(typeof process.send,'function');const gates=await checkedGate(phase,context.attemptId,{runnerPid:context.runnerPid,output:context.output});assert.equal(context.freezeSha256,gates.freezeSha256);assert.equal(context.g3Sha256,gates.g3Sha256);return context;
}

export async function stopFixtureDiskSampling(context,runDir){
 assert.equal(typeof process.send,'function','Fixture cleanup requires the owned runner IPC channel');
 const token=randomUUID();
 await new Promise((yes,no)=>{
  const timer=setTimeout(()=>finish(new Error('Disk sampler cleanup handshake deadline')),Math.max(1,context.hardDeadlineAt-LIMITS.cleanupReserveMs-Date.now()));
  const finish=error=>{clearTimeout(timer);process.off('message',listener);process.off('disconnect',disconnected);if(error)no(error);else yes();};
  const listener=message=>{if(message?.type==='fixture-disk-stopped'&&message.token===token)finish();};
  const disconnected=()=>finish(new Error('Runner disconnected before disk stop acknowledgment'));
  process.on('message',listener);process.once('disconnect',disconnected);
  process.send({type:'fixture-closing',token,phase:context.phase,runDir},error=>{if(error)finish(error);});
 });
}

async function main(){
 const args=process.argv.slice(2);assert.equal(args.length,4,'Use --phase P3 --attempt H6-P3-capacity-01');assert.equal(args[0],'--phase');assert.equal(args[2],'--attempt');const phase=args[1],attemptId=args[3];
 const gates=await checkedGate(phase,attemptId);
 const startedAt=Date.now(),workDeadlineAt=startedAt+LIMITS.workMs,hardDeadlineAt=startedAt+LIMITS.phaseMs;
 const output=join(BASE,'dev/runs',`${ATTEMPT_ID}-${phase}-${startedAt}-${randomUUID().slice(0,8)}`),commandLog=join(output,'command.log');
 let child,tempParent,context,exitCode=null,firstFailure=null,childFirstFailure=null,socketBudget=null,timer,samplePromise=null,stopped=false,diskStopped=false,fixtureLifecycle='STARTUP',temporaryDirectoryRemoved=false;
 let remainingOwned=null,inventoryVerification='UNKNOWN',lastInventoryAt=null,unknownBytes=0,unknownLines=0,highWaterRss=0;
 const known=new Map(),samples=[],lifecycle=[],cleanupErrors=[],suppressed=createHash('sha256');
 const fail=(stage,code)=>{firstFailure??={stage,code};};
 const terminal=extra=>({phase,attemptId:ATTEMPT_ID,g3ReviewSha256:gates.g3Sha256,freezeSha256:gates.freezeSha256,childFirstFailure,socketBudget,exitCode:firstFailure?1:0,childExitCode:exitCode,firstFailure,retries:0,remainingOwned,inventoryVerification,lastInventoryAt,lastKnownOwned:[...known.values()],temporaryDirectoryRemoved,cleanupComplete:inventoryVerification==='VERIFIED'&&remainingOwned?.length===0&&temporaryDirectoryRemoved,fixtureLifecycle,lifecycle,cleanupErrors,elapsedMs:Date.now()-startedAt,deadlineMs:LIMITS.phaseMs,workBudgetMs:LIMITS.workMs,cleanupIncludedInDeadline:true,...extra});
 const best=async(stage,operation)=>{try{return await operation();}catch{fail(stage,'BEST_EFFORT_OPERATION_FAILED');cleanupErrors.push({stage,at:Date.now()});return null;}};
 const register=async()=>{
  try{
   const rows=await processInventory();for(const row of descendants(rows,process.pid))if(row.pid!==process.pid)known.set(row.pid,row);
   if(child?.exitCode===null)for(const row of rows)if(row.pgid===child.pid&&row.pid!==process.pid)known.set(row.pid,row);
   remainingOwned=rows.filter(row=>row.pid!==process.pid&&known.get(row.pid)?.birth===row.birth);Object.defineProperty(remainingOwned,'psFilter',{value:Object.freeze({...rows.psFilter})});inventoryVerification='VERIFIED';lastInventoryAt=Date.now();return remainingOwned;
  }catch{remainingOwned=null;inventoryVerification='UNKNOWN';throw new Error('OWNED_INVENTORY_UNAVAILABLE');}
 };
 const inspect=async stage=>{try{return await register();}catch{fail(stage,'OWNED_INVENTORY_UNAVAILABLE');cleanupErrors.push({stage,at:Date.now()});return null;}};
 const verifyKnown=async()=>{
  if(!known.size)return [];
  try{const {stdout}=await execFileAsync('ps',['-p',[...known.keys()].join(','),'-o',PS_COLUMNS],{timeout:1000,maxBuffer:2*1024*1024});return parseInventory(stdout).filter(row=>known.get(row.pid)?.birth===row.birth);}
  catch{fail('SIGNAL_VERIFICATION','KNOWN_PID_BIRTH_UNVERIFIED');cleanupErrors.push({stage:'SIGNAL_VERIFICATION',at:Date.now()});return null;}
 };
 const signalOwned=async signal=>{
  const rows=await inspect('SIGNAL_INVENTORY')??await verifyKnown();
  if(rows===null)return;
  for(const row of [...rows].reverse())try{process.kill(row.pid,signal);}catch(error){if(error.code!=='ESRCH'){fail('SIGNAL','OWNED_SIGNAL_FAILED');cleanupErrors.push({stage:'SIGNAL',pid:row.pid,at:Date.now()});}}
 };
 const alive=rows=>rows.filter(row=>!row.state.startsWith('Z'));
 const until=async deadline=>{while(Date.now()<deadline){const rows=await inspect('WAIT_INVENTORY');if(rows===null||!alive(rows).length)return;await new Promise(yes=>setTimeout(yes,100));}};
 const terminate=async()=>{await signalOwned('SIGTERM');await until(Math.min(Date.now()+LIMITS.termGraceMs,hardDeadlineAt-LIMITS.cleanupReserveMs));await signalOwned('SIGKILL');};
 // Reserve 500 ms inside the 180 s envelope for a bounded synchronous emergency record.
 const absoluteTimer=setTimeout(()=>{
  fail('HARD_DEADLINE','PHASE_INTERRUPTED_CLEANUP_INCOMPLETE');inventoryVerification='UNKNOWN';remainingOwned=null;
  const attemptedSignals=[];
  if(known.size)try{
   const rows=parseInventory(execFileSync('ps',['-p',[...known.keys()].join(','),'-o',PS_COLUMNS],{encoding:'utf8',timeout:150,maxBuffer:2*1024*1024}));
   for(const row of rows)if(known.get(row.pid)?.birth===row.birth)try{process.kill(row.pid,'SIGKILL');attemptedSignals.push({pid:row.pid,birth:row.birth,signal:'SIGKILL'});}catch{/* No unverified PID is signaled. */}
  }catch{cleanupErrors.push({stage:'HARD_DEADLINE_BIRTH_VERIFICATION',at:Date.now()});}
  const minimum=terminal({status:'RED',hardDeadline:true,attemptedSignals,cleanupComplete:false});
  for(const name of ['hard-deadline.json','terminal-hard-deadline.json'])try{writeFileSync(join(output,name),JSON.stringify(minimum,null,2)+'\n',{flag:'wx'});}catch{/* Independent best-effort files; never claim cleanup success. */}
  process.exit(124);
 },LIMITS.phaseMs-500);
 try{
  await mkdir(output,{recursive:true,mode:0o700});
  await persist(join(BASE,'dev',`claim-${ATTEMPT_ID}.json`),{phase,attemptId:ATTEMPT_ID,g3ReviewSha256:gates.g3Sha256,runnerPid:process.pid,output,startedAt,freezeSha256:gates.freezeSha256,retry:0});
  const contract=await socketContract(),shortRoot=await realpath('/tmp');assert.equal(shortRoot,'/private/tmp');assert.equal((await lstat(shortRoot)).isDirectory(),true);
  const plannedFutureTemplateBytes=checkSocketBytes(join(shortRoot,'h6-XXXXXX','folego-hosted-XXXXXX','control.sock'));
  tempParent=await mkdtemp(join(shortRoot,'h6-'));await chmod(tempParent,0o700);const owned=await lstat(tempParent);assert.equal(owned.isSymbolicLink(),false);assert.equal(owned.uid,process.getuid());assert.equal(owned.mode&0o777,0o700);
  const resolvedParent=await realpath(tempParent);assert.equal(resolvedParent,tempParent);assert.match(basename(resolvedParent),/^h6-[A-Za-z0-9]{6}$/);
  socketBudget={...contract,plannedFutureTemplateBytes,resolvedFutureTemplateBytes:checkSocketBytes(join(resolvedParent,'folego-hosted-XXXXXX','control.sock')),suffixBytes:6,parentOwned:true,parentMode:'0700',actualSocketObserved:false};
  await persist(join(output,'socket-path-budget.json'),socketBudget);
  context={phase,attemptId:ATTEMPT_ID,socketBudget,output,tempParent,runnerPid:process.pid,startedAt,workDeadlineAt,hardDeadlineAt,freezeSha256:gates.freezeSha256,g3Sha256:gates.g3Sha256};
  await persist(join(output,'context.json'),context);await persist(join(output,'sources.json'),gates.freeze);await persist(join(output,'invocation.json'),{argv:[process.execPath,'tests/saas-hosted-h6-maximum.runtime.ts','--phase',phase,'--attempt',ATTEMPT_ID],attemptId:ATTEMPT_ID,gateFile:G3_GATE_FILE,limits:LIMITS,retry:0,nodeVersion:process.version,globalEnvironment:'minimal; no env/profile/NODE_OPTIONS inherited',gate:'G3 exact P3 single-use; separate static source review and G2 budget required'});
  await persist(join(output,'process.json'),{runnerPid:process.pid,startedAt,tempParent,ownedTemporaryParent:true});
 }catch{
  fail('PRE_RUNTIME_SETUP','SETUP_OR_SINGLE_USE_CLAIM_REJECTED');remainingOwned=[];inventoryVerification='VERIFIED';
  if(tempParent)await best('SETUP_TEMP_CLEANUP',async()=>{await rm(tempParent,{recursive:true,force:true});temporaryDirectoryRemoved=await lstat(tempParent).then(()=>false,error=>error.code==='ENOENT');});else temporaryDirectoryRemoved=true;
  await best('SETUP_TERMINAL',()=>persist(join(output,'terminal.json'),terminal({runtimeStarted:false})));clearTimeout(absoluteTimer);process.exitCode=1;return;
 }
 const sample=()=>{
  if(samplePromise||stopped)return samplePromise;
  samplePromise=(async()=>{
   try{
    const rows=await register();assert.ok(samples.length<LIMITS.maxSamples,'Sample bound');let ownership;
    if(!diskStopped){try{ownership=await json(join(output,'runtime-ownership.json'));}catch(error){if(error.code!=='ENOENT'||fixtureLifecycle!=='STARTUP')throw error;}}
    let measured;
    if(ownership&&!diskStopped){assert.equal(ownership.pid,child.pid);assert.ok(['STARTUP','ACTIVE'].includes(fixtureLifecycle));fixtureLifecycle='ACTIVE';measured=await resources(context,ownership.runDir);}
    else{
     const disk=diskStopped?null:await diskUsage(tempParent);if(disk)assert.ok(Math.max(disk.apparentBytes,disk.allocatedBytes)<=LIMITS.diskBytes);
     measured={at:Date.now(),disk,diskScope:disk?'OWNED_TEMP_PARENT_STARTUP':null,stage:diskStopped?'FIXTURE_DISK_STOPPED_RSS_CONTINUES':'FIXTURE_STARTUP',rss:{nodePid:process.pid,nodeBytes:process.memoryUsage().rss,ownedSumBytes:process.memoryUsage().rss+rows.reduce((sum,row)=>sum+row.rssBytes,0),processes:rows},sampledOnly:true,observerPsFilterApplied:rows.psFilter.applied,observerPsExcludedCount:rows.psFilter.excludedCount,observerPsProcessExcluded:rows.psFilter.observerPsProcessExcluded};
    }
    assert.ok(measured.rss.ownedSumBytes<=LIMITS.rssBytes);samples.push(measured);highWaterRss=Math.max(highWaterRss,measured.rss.ownedSumBytes);
   }catch{fail('RESOURCE_SAMPLE','LOCAL_RESOURCE_OBSERVATION_FAILED');}
  })().finally(()=>{samplePromise=null;});return samplePromise;
 };
 const closing=async message=>{
  if(message?.type!=='fixture-closing')return;
  try{
   assert.equal(message.phase,phase);assert.equal(typeof message.token,'string');assert.ok(['STARTUP','ACTIVE'].includes(fixtureLifecycle));
   // This transition is synchronous before any await: no new disk scan may start.
   diskStopped=true;fixtureLifecycle='CLOSING';lifecycle.push({state:'CLOSING',at:Date.now(),token:message.token});
   if(samplePromise)await samplePromise;
   const target=await realpath(message.runDir),root=await realpath(tempParent);assert.ok(within(root,target));
   lifecycle.push({state:'DISK_DRAINED',at:Date.now(),token:message.token});
   await new Promise((yes,no)=>child.send({type:'fixture-disk-stopped',token:message.token},error=>error?no(error):yes()));
  }catch{fail('FIXTURE_LIFECYCLE','DISK_STOP_HANDSHAKE_FAILED');}
 };
 process.once('SIGTERM',()=>fail('INTERRUPTED','RUNNER_TERMINATED'));process.once('SIGINT',()=>fail('INTERRUPTED','RUNNER_INTERRUPTED'));
 try{
  const free=await checkFreeDisk(context);await persist(join(output,'free-disk-before-spawn.json'),free);
  child=spawn(process.execPath,['tests/saas-hosted-h6-maximum.runtime.ts','--phase',phase,'--attempt',ATTEMPT_ID],{cwd:PACKAGE,detached:true,env:{PATH:process.env.PATH??'/usr/bin:/bin',TMPDIR:tempParent,LANG:'en_US.UTF-8',FOLEGO_H6_CONTEXT:join(output,'context.json')},stdio:['ignore','pipe','pipe','ipc']});
  child.on('message',message=>{if(message?.type==='fixture-closed'){if(fixtureLifecycle==='CLOSING'){fixtureLifecycle='CLOSED';lifecycle.push({state:'CLOSED',at:Date.now()});}else fail('FIXTURE_LIFECYCLE','CLOSED_WITHOUT_CLOSING');}else void closing(message);});
  // Register callbacks before awaiting any file IO, so an early close/error cannot be lost.
  const redact=chunk=>{unknownBytes+=chunk.length;unknownLines+=chunk.toString().split('\n').length-1;suppressed.update(chunk);};child.stdout.on('data',redact);child.stderr.on('data',redact);
  child.once('close',code=>{exitCode=code??1;});child.once('error',()=>{fail('SPAWN','CHILD_START_FAILED');exitCode=1;});
  await persist(join(output,'child-process.json'),{pid:child.pid,pgid:child.pid,startedAt:Date.now()});
  timer=setInterval(()=>void sample(),LIMITS.sampleMs);await register();
  while(exitCode===null&&!firstFailure&&Date.now()<workDeadlineAt)await new Promise(yes=>setTimeout(yes,50));
  if(exitCode===null){fail('WORK_DEADLINE','PHASE_INTERRUPTED');await terminate();}
  // RSS/process sampling stays active through the child's close. Disk stopped only at its acknowledged lifecycle transition.
  if(exitCode!==0)fail('CHILD_RESULT','PHASE_FAILED_OR_INTERRUPTED');
  const resultBytes=await readFile(join(output,'result.json')).catch(()=>null),result=resultBytes?JSON.parse(resultBytes):null;
  if(result?.firstFailure){const value=result.firstFailure;childFirstFailure={resultSha256:sha(resultBytes),...assertionAttribution(value),code:typeof value.code==='string'&&/^[A-Z0-9_]{1,64}$/.test(value.code)?value.code:'UNKNOWN',systemError:systemErrorDescriptor(value.systemError)};if(firstFailure?.stage==='CHILD_RESULT')firstFailure={...firstFailure,assertionId:childFirstFailure.assertionId,assertionStage:childFirstFailure.assertionStage,childStage:childFirstFailure.stage};}
  if(result?.status!=='PASS')fail('RESULT','MISSING_OR_FAILED_PHASE_RESULT');
  if(fixtureLifecycle!=='CLOSED')fail('FIXTURE_LIFECYCLE','MISSING_CLOSED_NOTIFICATION');
 }catch{fail('RUNNER','RUNNER_FAILED');}
 finally{
  await best('OWNED_TERMINATION',async()=>{const rows=await inspect('FINAL_PRE_CLEANUP_INVENTORY');if(rows===null||rows.length){if(rows?.length)fail('PROCESS_CLEANUP','OWNED_DESCENDANT_REMAINED');await terminate();}});
  clearInterval(timer);stopped=true;if(samplePromise)await best('SAMPLE_DRAIN',()=>samplePromise);
  const remaining=await inspect('FINAL_CLEANUP_INVENTORY');
  if(remaining===null)fail('PROCESS_CLEANUP','OWNERSHIP_UNKNOWN_CLEANUP_INCOMPLETE');else if(remaining.length)fail('PROCESS_CLEANUP','OWNED_DESCENDANT_REMAINED');
  if(remaining!==null&&!alive(remaining).length)await best('TEMP_CLEANUP',async()=>{await rm(tempParent,{recursive:true,force:true});temporaryDirectoryRemoved=await lstat(tempParent).then(()=>false,error=>error.code==='ENOENT');});
  if(!temporaryDirectoryRemoved)fail('TEMP_CLEANUP','OWNED_TEMPORARY_DIRECTORY_REMAINED_OR_UNKNOWN');
  const postCleanup=await inspect('FINAL_POST_CLEANUP_INVENTORY');if(postCleanup?.length)fail('PROCESS_CLEANUP','OWNED_DESCENDANT_REMAINED');
  await best('RESOURCES_EVIDENCE',()=>persist(join(output,'resources.json'),{cadenceMs:LIMITS.sampleMs,samples,observedHighWaterRssBytes:highWaterRss,absolutePeakMeasured:false,isolateHeapMeasured:false,billedCpuMeasured:false,fixtureLifecycle,lifecycle,inventoryVerification,lastInventoryAt,lastKnownOwned:[...known.values()]}));
  await best('MERGED_RESOURCE_EVIDENCE',async()=>{
   const measurements=await json(join(output,'measurements.json')),merged=[...samples,...measurements.resourceSamples.map(entry=>entry.sample)].sort((a,b)=>a.at-b.at);
   assert.ok(merged.length>0&&merged.length<=LIMITS.maxSamples);
   for(const sample of merged){assert.ok(sample.rss.ownedSumBytes<=LIMITS.rssBytes);if(sample.disk)assert.ok(Math.max(sample.disk.apparentBytes,sample.disk.allocatedBytes)<=LIMITS.diskBytes);}
   await persist(join(output,'resource-summary.json'),{samples:merged.length,observedHighWaterRssBytes:Math.max(...merged.map(sample=>sample.rss.ownedSumBytes)),observedHighWaterDiskBytes:Math.max(0,...merged.filter(sample=>sample.disk).map(sample=>Math.max(sample.disk.apparentBytes,sample.disk.allocatedBytes))),budgets:LIMITS,absolutePeakMeasured:false,isolateHeapMeasured:false,billedCpuMeasured:false});
  });
  await best('COMMAND_EVIDENCE',()=>writeFile(commandLog,JSON.stringify({event:'suppressed-child-output',bytes:unknownBytes,lines:unknownLines,sha256:suppressed.digest('hex')})+'\n',{flag:'a'}));
  await best('IPC_DISCONNECT',async()=>{if(child?.connected)child.disconnect();});
  const terminalWritten=await best('TERMINAL_EVIDENCE',async()=>{await persist(join(output,'terminal.json'),terminal());return true;});
  if(!terminalWritten)try{writeFileSync(join(output,'terminal-minimum.json'),JSON.stringify(terminal({status:'RED'}),null,2)+'\n',{flag:'wx'});}catch{/* Independent emergency file; original failure stays in memory. */}
  if(!firstFailure&&terminalWritten)await best('PASS_RECEIPT',async()=>{const resultBytes=await readFile(join(output,'result.json')),terminalBytes=await readFile(join(output,'terminal.json'));await persist(join(BASE,'dev',`pass-${ATTEMPT_ID}.json`),{phase,attemptId:ATTEMPT_ID,g3ReviewSha256:gates.g3Sha256,freezeSha256:gates.freezeSha256,relativeDirectory:resolve(output).slice(BASE.length+1),resultSha256:sha(resultBytes),terminalSha256:sha(terminalBytes)});});
  if(firstFailure&&terminalWritten)try{writeFileSync(join(output,'finalization-status.json'),JSON.stringify(terminal({status:'RED'}),null,2)+'\n',{flag:'wx'});}catch{/* Best effort independent of the inventory and regular terminal writer. */}
  clearTimeout(absoluteTimer);process.exitCode=firstFailure?1:0;
 }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(()=>{process.stderr.write('H6 runner blocked before phase start; check G3/source review/G2, freeze and single-use P3 claim.\n');process.exitCode=1;});
