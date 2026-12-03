import {defineConfig} from '@playwright/test';
export default defineConfig({testDir:'./tests',testMatch:'saas-service-worker.spec.ts',workers:1,fullyParallel:false,timeout:60000,expect:{timeout:15000},retries:0,
 reporter:[['list'],['json',{outputFile:'qa/saas01-sw-browser-results.json'}]],outputDir:'qa/saas01-sw-browser-artifacts',
 use:{baseURL:'http://127.0.0.1:5190',headless:true,serviceWorkers:'allow',locale:'pt-BR',timezoneId:'America/Sao_Paulo',screenshot:'only-on-failure',trace:'retain-on-failure'},
 projects:['chromium','webkit'].flatMap(browserName=>[320,390,1440].map(width=>({name:`${browserName}-${width}`,use:{browserName:browserName as 'chromium'|'webkit',viewport:{width,height:1000}}}))),
 webServer:{command:'node tests/helpers/saas-sw-server.mjs',url:'http://127.0.0.1:5190/__qa/state',reuseExistingServer:false,timeout:120000},
});
