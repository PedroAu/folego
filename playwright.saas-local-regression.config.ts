import {defineConfig} from '@playwright/test';

// Run the complete original suite, unchanged, against a fresh non-hosted production artifact.
export default defineConfig({
 testDir:'./tests',testMatch:'ui.spec.ts',workers:1,fullyParallel:false,retries:0,timeout:30_000,
 reporter:[['list'],['json',{outputFile:'qa/saas-local-regression/results.json'}]],
 outputDir:'qa/saas-local-regression/artifacts',
 use:{baseURL:'http://127.0.0.1:5192',headless:true,serviceWorkers:'allow',viewport:{width:1440,height:1000},
  locale:'pt-BR',timezoneId:'America/Sao_Paulo',screenshot:'only-on-failure',trace:'retain-on-failure',
  // Every non-loopback browser request reaches only the rejecting fixture proxy, never the Internet.
  proxy:{server:'http://127.0.0.1:5192',bypass:'127.0.0.1,localhost'}},
 projects:[{name:'local-chromium',use:{browserName:'chromium'}},{name:'local-webkit',use:{browserName:'webkit'}}],
 webServer:{command:'node tests/helpers/saas-local-regression-server.mjs',url:'http://127.0.0.1:5192/__qa/ready',reuseExistingServer:false,gracefulShutdown:{signal:'SIGTERM',timeout:5_000},timeout:120_000},
});
