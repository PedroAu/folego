import {defineConfig} from '@playwright/test';
export default defineConfig({
  testDir:'./tests', testMatch:'ui.spec.ts', workers:1, fullyParallel:false,
  timeout:30000, reporter:[['list'],['json',{outputFile:'qa/ui-results.json'}]],
  outputDir:'qa/test-results',
  use:{baseURL:'http://127.0.0.1:4318',headless:true,viewport:{width:1440,height:1000},screenshot:'only-on-failure',trace:'retain-on-failure'},
});
