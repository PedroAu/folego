import {defineConfig} from '@playwright/test';
export default defineConfig({
  testDir:'./tests',testMatch:'bank-ui.spec.ts',workers:1,fullyParallel:false,timeout:120000,expect:{timeout:15000},
  reporter:[['list']],outputDir:'/tmp/folego-bank-test-results',
  use:{baseURL:'http://127.0.0.1:5173',headless:true,serviceWorkers:'block',viewport:{width:1440,height:1000},screenshot:'only-on-failure',trace:'retain-on-failure'},
  // The lead starts the stable Vinext server; this config never starts or builds it.
});
