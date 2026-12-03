import {readFileSync,writeFileSync} from 'node:fs';
import {emptyState,validateState,reduceState,summary,simulateDebt,demoState,today} from './core.ts';
import type {Action} from './core.ts';
const [command='help',file,...args]=process.argv.slice(2);
try{
 if(command==='help') console.log('Fôlego CLI\ninit <arquivo> | demo <arquivo> | summary <arquivo> [AAAA-MM] | mutate <arquivo> <action JSON> | simulate <arquivo> <orçamento em centavos> [avalanche|snowball] | validate <arquivo>\nmutate suporta transaction-add/delete/category, debt-add/delete/pay, goal-add/delete/contribute, bank-sync/disconnect. Veja src/core.ts para contrato.');
 else if(!file)throw new Error('Informe o arquivo de dados.');
 else if(command==='init'||command==='demo')writeFileSync(file,JSON.stringify(command==='demo'?demoState():emptyState(),null,2),{flag:'wx',mode:0o600});
 else {const s=validateState(JSON.parse(readFileSync(file,'utf8')));if(command==='summary')console.log(JSON.stringify(summary(s,args[0]??today().slice(0,7)),null,2));
 else if(command==='mutate'){const next=reduceState(s,JSON.parse(args[0]) as Action);writeFileSync(file,JSON.stringify(next,null,2),{mode:0o600});console.log('Dados atualizados.');}
 else if(command==='simulate')console.log(JSON.stringify(simulateDebt(s.debts,Number(args[0]),args[1]==='snowball'?'snowball':'avalanche'),null,2));
 else if(command==='validate')console.log('Backup válido.');else throw new Error('Comando desconhecido.');}
}catch(e){console.error(e instanceof Error?e.message:'Erro de operação.');process.exitCode=1;}
