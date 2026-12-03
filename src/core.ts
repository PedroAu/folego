export type Transaction = {id:string; description:string; amountCents:number; type:'income'|'expense'|'transfer'; date:string; category:string; source:'manual'|'bank'; accountId?:string; debtId?:string; goalId?:string};
export type Debt = {id:string; name:string; balanceCents:number; originalCents:number; rate:number|null; minimumCents:number; dueDay:number};
export type Goal = {id:string; name:string; targetCents:number; savedCents:number; monthlyCents:number};
export type Connection = {itemId:string; institution:string; status:string; lastSyncedAt:string};
export type State = {version:1; transactions:Transaction[]; debts:Debt[]; goals:Goal[]; connections:Connection[]};
export type Action =
 | {type:'transaction-add'; transaction:Transaction}
 | {type:'transaction-delete'; id:string}
 | {type:'transaction-edit'; transaction:Transaction}
 | {type:'reconcile'; manualId:string; bankId:string}
 | {type:'transaction-category'; id:string; category:string; transactionType:Transaction['type']}
 | {type:'debt-add'; debt:Debt} | {type:'debt-update'; debt:Debt} | {type:'debt-delete'; id:string}
 | {type:'debt-pay'; id:string; amountCents:number; date:string; transactionId?:string; newId:string}
 | {type:'goal-add'; goal:Goal} | {type:'goal-delete'; id:string}
 | {type:'goal-contribute'; id:string; amountCents:number; date:string; newId:string; transactionId?:string}
 | {type:'bank-sync'; transactions:Transaction[]; connection:Connection}
 | {type:'bank-disconnect'; itemId:string};
export const emptyState = ():State => ({version:1,transactions:[],debts:[],goals:[],connections:[]});
export const categories = ['Moradia','Alimentação','Transporte','Saúde','Lazer','Educação','Assinaturas','Dívidas','Renda','Reserva','Importado','Outros'];
export const money = (n:number):string => (n/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
export function cents(input:string):number {
 const cleaned=input.trim().replace(/^R\$\s*/,'');
 if (!/^(?:\d{1,3}(?:\.\d{3})*|\d+)(?:,\d{1,2})?$/.test(cleaned)) throw new Error('Use um valor como 1.250,50.');
 const [integer, decimal='']=cleaned.replaceAll('.','').split(',');
 const n=Number(integer)*100+Number(decimal.padEnd(2,'0'));
 if(!Number.isSafeInteger(n)||n<=0||n>100_000_000_000) throw new Error('Informe um valor positivo de até R$ 1 bilhão.');
 return n;
}
export function today():string { const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
function object(v:unknown):Record<string,unknown> {if(!v||typeof v!=='object'||Array.isArray(v)) throw new Error('Arquivo de dados inválido.'); return v as Record<string,unknown>;}
function text(v:unknown,max=160):string {if(typeof v!=='string'||!v.trim()||v.length>max)throw new Error('Texto ausente ou muito longo.');return v;}
function integer(v:unknown,zero=false):number {if(typeof v!=='number'||!Number.isSafeInteger(v)||v<(zero?0:1)||v>100_000_000_000)throw new Error('Valor monetário inválido.');return v;}
function date(v:unknown):string {const s=text(v,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s).toISOString().slice(0,10)!==s) throw new Error('Data inválida.');return s;}
function unique(list:{id:string}[]) {if(new Set(list.map(x=>x.id)).size!==list.length)throw new Error('Identificadores duplicados.');}
export function validateState(raw:unknown):State {
 const r=object(raw);if(r.version!==1)throw new Error('Versão de backup não suportada.');
 for(const k of ['transactions','debts','goals','connections'])if(!Array.isArray(r[k])||(r[k] as unknown[]).length>100_000)throw new Error('Lista de dados inválida ou muito grande.');
 const transactions=(r.transactions as unknown[]).map(v=>{const t=object(v);if(!['income','expense','transfer'].includes(String(t.type))||!['manual','bank'].includes(String(t.source)))throw new Error('Tipo ou origem inválida.');
  const tx:Transaction={id:text(t.id,180),description:text(t.description),amountCents:integer(t.amountCents),type:t.type as Transaction['type'],date:date(t.date),category:text(t.category,60),source:t.source as Transaction['source']};
  for(const key of ['accountId','debtId','goalId'] as const)if(t[key]!==undefined)tx[key]=text(t[key],180);return tx;});
 const debts=(r.debts as unknown[]).map(v=>{const d=object(v);if(d.rate!==null&&(typeof d.rate!=='number'||!Number.isFinite(d.rate)||d.rate<0||d.rate>100))throw new Error('Taxa mensal inválida.');
 const due=integer(d.dueDay);if(due>31)throw new Error('Dia de vencimento inválido.');const balance=integer(d.balanceCents,true),original=integer(d.originalCents);if(balance>original)throw new Error('Saldo da dívida maior que valor original.');return {id:text(d.id),name:text(d.name),balanceCents:balance,originalCents:original,rate:d.rate as number|null,minimumCents:integer(d.minimumCents,true),dueDay:due};});
 const goals=(r.goals as unknown[]).map(v=>{const g=object(v);return {id:text(g.id),name:text(g.name),targetCents:integer(g.targetCents),savedCents:integer(g.savedCents,true),monthlyCents:integer(g.monthlyCents,true)};});
 const connections=(r.connections as unknown[]).map(v=>{const c=object(v);const last=text(c.lastSyncedAt,40);if(!Number.isFinite(Date.parse(last)))throw new Error('Última sincronização inválida.');return {itemId:text(c.itemId),institution:text(c.institution),status:text(c.status,80),lastSyncedAt:last};});
 unique(transactions);unique(debts);unique(goals);if(new Set(connections.map(c=>c.itemId)).size!==connections.length)throw new Error('Conexões duplicadas.');
 for(const values of [transactions.map(t=>t.amountCents),debts.map(d=>d.originalCents),goals.map(g=>g.savedCents),goals.map(g=>g.targetCents),goals.map(g=>g.monthlyCents)]){if(!Number.isSafeInteger(values.reduce((n,v)=>n+v,0)))throw new Error('O total excede o limite de precisão em centavos.');}
 for(const t of transactions) {if(t.debtId&&(t.goalId||t.type!=='expense'))throw new Error('Vínculo de pagamento inválido.');if(t.goalId&&t.type!=='transfer')throw new Error('Vínculo de aporte inválido.');if(t.debtId&&!debts.some(d=>d.id===t.debtId))throw new Error('Pagamento sem dívida correspondente.');if(t.goalId&&!goals.some(g=>g.id===t.goalId))throw new Error('Aporte sem meta correspondente.');}
 return {version:1,transactions,debts,goals,connections};
}
export function reduceState(state:State, action:Action):State {
 const s=structuredClone(state);
 switch(action.type){
 case 'transaction-add':s.transactions.push(action.transaction);break;
 case 'transaction-edit':{const index=s.transactions.findIndex(t=>t.id===action.transaction.id);const existing=s.transactions[index];if(!existing||existing.source!=='manual'||existing.debtId||existing.goalId||action.transaction.debtId||action.transaction.goalId)throw new Error('Este movimento não pode ser editado; preserve seu vínculo ou origem bancária.');s.transactions[index]={...action.transaction,id:existing.id,source:'manual'};break;}
 case 'reconcile':{const manual=s.transactions.find(t=>t.id===action.manualId),bank=s.transactions.find(t=>t.id===action.bankId);if(!manual||!bank||manual.source!=='manual'||bank.source!=='bank'||!(manual.debtId||manual.goalId)||bank.debtId||bank.goalId||manual.amountCents!==bank.amountCents)throw new Error('Registros incompatíveis para conciliar.');bank.debtId=manual.debtId;bank.goalId=manual.goalId;bank.category=manual.category;bank.type=manual.type;s.transactions=s.transactions.filter(t=>t.id!==manual.id);break;}
 case 'transaction-delete':{const tx=s.transactions.find(t=>t.id===action.id);if(tx?.source==='bank')throw new Error('Movimentos bancários devem ser classificados, não excluídos.');if(tx?.debtId||tx?.goalId)throw new Error('Este movimento pertence a um pagamento ou aporte; preserve o histórico.');s.transactions=s.transactions.filter(t=>t.id!==action.id);break;}
 case 'transaction-category':{const tx=s.transactions.find(t=>t.id===action.id);if(!tx)throw new Error('Movimento não encontrado.');if(tx.debtId||tx.goalId)throw new Error('Pagamento ou aporte já vinculado.');tx.category=action.category;tx.type=action.transactionType;break;}
 case 'debt-add':s.debts.push(action.debt);break;
 case 'debt-update':{const index=s.debts.findIndex(d=>d.id===action.debt.id);if(index<0)throw new Error('Dívida não encontrada.');s.debts[index]={...action.debt,originalCents:Math.max(s.debts[index].originalCents,action.debt.balanceCents)};break;}
 case 'debt-delete':if(s.transactions.some(t=>t.debtId===action.id))throw new Error('Esta dívida tem pagamentos registrados; preserve o histórico.');s.debts=s.debts.filter(d=>d.id!==action.id);break;
 case 'debt-pay':{const debt=s.debts.find(d=>d.id===action.id);if(!debt)throw new Error('Dívida não encontrada.');integer(action.amountCents);date(action.date);if(action.amountCents>debt.balanceCents)throw new Error('Pagamento maior que o saldo registrado.');
  if(action.transactionId){const tx=s.transactions.find(t=>t.id===action.transactionId);if(!tx||tx.type!=='expense'||tx.debtId||tx.goalId||tx.amountCents!==action.amountCents)throw new Error('Selecione uma despesa ainda não vinculada com o mesmo valor.');tx.debtId=debt.id;tx.category='Dívidas';}
  else s.transactions.push({id:action.newId,description:`Pagamento: ${debt.name}`,amountCents:action.amountCents,type:'expense',date:action.date,category:'Dívidas',source:'manual',debtId:debt.id});
  debt.balanceCents-=action.amountCents;break;}
 case 'goal-add':s.goals.push(action.goal);break;
 case 'goal-delete':if(s.transactions.some(t=>t.goalId===action.id))throw new Error('Esta meta tem aportes registrados; preserve o histórico.');s.goals=s.goals.filter(g=>g.id!==action.id);break;
 case 'goal-contribute':{const g=s.goals.find(g=>g.id===action.id);if(!g)throw new Error('Meta não encontrada.');integer(action.amountCents);date(action.date);g.savedCents+=action.amountCents;
 if(action.transactionId){const tx=s.transactions.find(t=>t.id===action.transactionId);if(!tx||tx.type==='income'||tx.debtId||tx.goalId||tx.amountCents!==action.amountCents)throw new Error('Selecione uma saída ou transferência ainda não vinculada com o mesmo valor.');tx.goalId=g.id;tx.type='transfer';tx.category='Reserva';}
 else s.transactions.push({id:action.newId,description:`Aporte: ${g.name}`,amountCents:action.amountCents,type:'transfer',date:action.date,category:'Reserva',source:'manual',goalId:g.id});break;}
 case 'bank-sync':{const seen=new Map(s.transactions.map(t=>[t.id,t]));for(const tx of action.transactions){const existing=seen.get(tx.id);if(existing){if(existing.debtId||existing.goalId){if(existing.amountCents!==tx.amountCents)throw new Error('Banco alterou valor de pagamento vinculado. Revise antes de importar.');continue;}seen.set(tx.id,{...tx,category:existing.category,type:existing.type});}else seen.set(tx.id,tx);}s.transactions=[...seen.values()];s.connections=s.connections.filter(c=>c.itemId!==action.connection.itemId);s.connections.push(action.connection);break;}
 case 'bank-disconnect':s.connections=s.connections.filter(c=>c.itemId!==action.itemId);break;
 default:throw new Error('Operação não reconhecida.');
 }return validateState(s);
}
export function summary(s:State,month:string){const tx=s.transactions.filter(t=>t.date.startsWith(month));const sum=(type:Transaction['type'])=>tx.filter(t=>t.type===type).reduce((n,t)=>n+t.amountCents,0);const income=sum('income'),expense=sum('expense'),allocated=tx.filter(t=>t.type==='transfer'&&t.goalId).reduce((n,t)=>n+t.amountCents,0);const spending:Record<string,number>={};for(const t of tx.filter(t=>t.type==='expense'))spending[t.category]=(spending[t.category]||0)+t.amountCents;
 return {income,expense,allocated,result:income-expense,available:income-expense-allocated,debt:s.debts.reduce((n,d)=>n+d.balanceCents,0),saved:s.goals.reduce((n,g)=>n+g.savedCents,0),count:tx.length,spending};}
export function simulateDebt(debts:Debt[],budget:number,strategy:'avalanche'|'snowball'):{months:number|null;interestCents:number;reason:string|null}{
 const active=debts.filter(d=>d.balanceCents>0);if(!active.length)return {months:0,interestCents:0,reason:null};if(active.some(d=>d.rate===null))return {months:null,interestCents:0,reason:'Informe a taxa de todas as dívidas para estimar o prazo.'};
 if(!Number.isSafeInteger(budget)||budget<=0)return {months:null,interestCents:0,reason:'Informe um orçamento mensal positivo.'};if(active.reduce((n,d)=>n+d.minimumCents,0)>budget)return {months:null,interestCents:0,reason:'Orçamento menor que a soma dos pagamentos mínimos.'};
 let balances=active.map(d=>({...d}));let interest=0;
 for(let month=1;month<=600;month++){
  const before=balances.reduce((n,d)=>n+d.balanceCents,0);for(const d of balances){const fee=Math.round(d.balanceCents*(d.rate??0)/100);d.balanceCents+=fee;interest+=fee;}if(!Number.isSafeInteger(interest)||!Number.isSafeInteger(balances.reduce((n,d)=>n+d.balanceCents,0)))return {months:null,interestCents:0,reason:'Os valores do cenário excedem o limite de precisão em centavos.'};let remaining=budget;
  for(const d of balances){const pay=Math.min(remaining,d.minimumCents,d.balanceCents);d.balanceCents-=pay;remaining-=pay;}
  balances.sort((a,b)=>strategy==='avalanche'?(b.rate??0)-(a.rate??0)||a.balanceCents-b.balanceCents:a.balanceCents-b.balanceCents);
  for(const d of balances){const pay=Math.min(remaining,d.balanceCents);d.balanceCents-=pay;remaining-=pay;}
  balances=balances.filter(d=>d.balanceCents>0);if(!balances.length)return {months:month,interestCents:interest,reason:null};
  if(balances.reduce((n,d)=>n+d.balanceCents,0)>=before)return {months:null,interestCents:interest,reason:'Neste cenário, o orçamento não reduz o saldo. Reveja juros e valor mensal.'};
 }return {months:null,interestCents:interest,reason:'Cenário ultrapassa o limite de 600 meses.'};
}
export function demoState():State {const month=today().slice(0,7);return validateState({version:1,connections:[],transactions:[
 {id:'d1',description:'Renda do mês',amountCents:650000,type:'income',date:`${month}-01`,category:'Renda',source:'manual'},
 ...[['Aluguel',180000,'Moradia'],['Mercado da semana',48690,'Alimentação'],['Transporte',18500,'Transporte'],['Internet',11990,'Assinaturas'],['Almoço',6200,'Alimentação'],['Cinema',5800,'Lazer']].map((v,i)=>({id:`d${i+2}`,description:v[0],amountCents:v[1],type:'expense',date:`${month}-${String(i+2).padStart(2,'0')}`,category:v[2],source:'manual'}))],
 debts:[{id:'demo-debt1',name:'Cartão de crédito',balanceCents:420000,originalCents:420000,rate:8.5,minimumCents:30000,dueDay:15},{id:'demo-debt2',name:'Empréstimo pessoal',balanceCents:680000,originalCents:680000,rate:2.1,minimumCents:45000,dueDay:20}],goals:[{id:'demo-goal',name:'Reserva de emergência',targetCents:1800000,savedCents:240000,monthlyCents:50000}]});}
