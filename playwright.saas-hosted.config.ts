import {defineConfig} from '@playwright/test';
import {hostedBase} from './tests/helpers/saas-hosted-control.ts';
export default defineConfig({
 testDir:'./tests',testMatch:['cloud-ui.spec.ts','bank-ui.spec.ts'],workers:1,fullyParallel:false,retries:0,timeout:120000,expect:{timeout:15000},
 globalSetup:'./tests/helpers/saas-hosted-global-setup.ts',
 reporter:[['list'],['json',{outputFile:'qa/saas-01-hosted-runtime-checkpoint/legacy-results.json'}]],outputDir:'qa/saas-01-hosted-runtime-checkpoint/legacy-artifacts',
 use:{baseURL:hostedBase(),headless:true,serviceWorkers:'block',viewport:{width:1440,height:1000},screenshot:'only-on-failure',trace:'retain-on-failure'},
});
