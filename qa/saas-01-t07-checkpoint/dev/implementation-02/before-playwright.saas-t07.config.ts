// Standalone Playwright browser harness: no Playwright Test reporter can serialize test data.
// Four cases are executed once, sequentially in one fresh fixture per explicitly selected engine.
export const T07_CONFIG=Object.freeze({
 engines:['chromium','webkit'] as const,cases:['T07-01','T07-02','T07-03','T07-04'] as const,
 workers:1,fullyParallel:false,retries:0,headless:true,viewport:{width:390,height:1000},
 locale:'pt-BR',timezoneId:'America/Sao_Paulo',serviceWorkers:'block' as const,
 assertionMs:5000,caseWorkMs:30000,trace:'off',HAR:false,video:false,screenshot:false,
 policy:Object.fromEntries(['admission','auth','read','mutation','restore','health'].map(name=>[name,{limit:256,windowMs:4_000_000_000_000}])),
 // Exactly24 fixed API emissions; optional source-attributed read-only cycles are parsed separately.
 routes:{cap:'/api/capabilities',account:'/api/v1/account',snapshot:'/api/v1/finance/snapshot',history:'/api/v1/finance/history',health:'/api/v1/health'},
 baseStages:{SETUP:['health','account:A','snapshot:A','account:B','snapshot:B','PUT:B','PUT:A','PUT:A'],
  'T07-01':['cap:A','account:A','snapshot:A'],
  'T07-02':['cap:A','account:A','snapshot:A','cap:A','account:A','history:A','cap:A','account:A'],
  'T07-03':['cap:B','account:B','snapshot:B'],FINAL:['snapshot:A','snapshot:B']},
 // At most3 additional source invocations; refresh may return after cap/account when superseded.
 // All finite stage variants are frozen; this is a strict grammar, not acceptance by <=46 alone.
 incidental:{maximumCycles:3,perDocumentMaximum:3,variants:[{id:'REFRESH',tokens:['cap','account','snapshot']},{id:'PROBE',tokens:['cap','account']},{id:'SUPERSEDED_AFTER_CAP',tokens:['cap']},{id:'SUPERSEDED_AFTER_ACCOUNT',tokens:['cap','account']}],
  callsites:['src/main.ts:176-180','src/cloud.ts:probeIdentity/inspectIdentity/refresh']},
 apiCaps:{health:1,PUT:3,cap:8,account:12,snapshot:16,history:6,total:46},
 documents:3,assets:128,windowMs:4_000_000_000_000,minWindowHeadroomMs:210000,
 expectedCSP:{enforce:'ABSENT',reportOnly:'ABSENT',meta:'ABSENT',integralResult:'NEEDS_WORK'},
});
