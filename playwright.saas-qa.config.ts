import {defineConfig} from '@playwright/test';
export default defineConfig({
 testDir:'./tests',testMatch:'saas-pwa-ui.spec.ts',workers:1,fullyParallel:false,timeout:30000,expect:{timeout:8000},
 reporter:[['list'],['json',{outputFile:'qa/saas01-pwa-browser-results.json'}]],outputDir:'qa/saas01-pwa-browser-artifacts',
 use:{baseURL:'http://127.0.0.1:5189',headless:true,locale:'pt-BR',timezoneId:'America/Sao_Paulo',serviceWorkers:'block',trace:'retain-on-failure',screenshot:'only-on-failure'},
 projects:['chromium','webkit'].flatMap(browserName=>[320,390,1440].map(width=>({name:`${browserName}-${width}`,use:{browserName:browserName as 'chromium'|'webkit',viewport:{width,height:1000}}}))),
 webServer:{command:'./node_modules/.bin/vite --config tests/helpers/saas-pwa-vite.config.ts',url:'http://127.0.0.1:5189/browser.html',reuseExistingServer:false,timeout:30000},
});
