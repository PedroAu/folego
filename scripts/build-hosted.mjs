import {spawnSync} from 'node:child_process';
import {cp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
function run(args,env={}){const result=spawnSync(process.execPath,args,{stdio:'inherit',env:{...process.env,...env}});if(result.error)throw result.error;if(result.status!==0)process.exit(result.status??1);}
run(['node_modules/vite/bin/vite.js','build','--config','vite.browser.config.ts','--mode','hosted'],{FOLEGO_BROWSER_OUT:'.browser-dist'});
await rm('public/assets',{recursive:true,force:true});
await cp('.browser-dist/assets','public/assets',{recursive:true});
for(const name of ['icon.svg','icon-192.png','icon-512.png','manifest.webmanifest','sw.js'])await cp(`public/${name}`,`.browser-dist/${name}`);
run(['scripts/precache.mjs','.browser-dist','hosted']);
await mkdir('app',{recursive:true});
await writeFile('app/shell.ts',`// Generated from the preserved Fôlego browser application.\nexport default ${JSON.stringify(await readFile('.browser-dist/index.html','utf8'))};\n`);
run(['scripts/run-framework.mjs','build']);
await cp('.browser-dist/sw.js','dist/client/sw.js');
