import {defineConfig} from '@playwright/test';
export default defineConfig({
  testDir:'./tests',testMatch:'cloud-ui.spec.ts',expect:{timeout:15_000},workers:1,fullyParallel:false,timeout:120000,
  reporter:[['list'],['json',{outputFile:'qa/cloud-ui-results.json'}]],outputDir:'qa/cloud-test-results',
  use:{baseURL:'http://127.0.0.1:5173',headless:true,viewport:{width:1440,height:1000},screenshot:'only-on-failure',trace:'retain-on-failure'},
  webServer:{command:'npm run dev',url:'http://127.0.0.1:5173',reuseExistingServer:true,timeout:120000},
});
