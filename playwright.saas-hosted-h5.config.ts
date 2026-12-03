import {defineConfig} from '@playwright/test';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
const output=process.env.FOLEGO_H5_OUTPUT??join('qa/saas-01-hosted-h5-checkpoint',`ui-dev-${Date.now()}-${randomUUID().slice(0,8)}`);

// Dedicated H5 inventory. No legacy suites, Vite server or pre-existing browser session.
export default defineConfig({
  testDir:'./tests',testMatch:'saas-hosted-h5.spec.ts',
  globalSetup:'./tests/helpers/saas-hosted-h5-fixture.ts',
  workers:1,fullyParallel:false,retries:0,timeout:120_000,expect:{timeout:5_000},
  reporter:[['list'],['json',{outputFile:join(output,'ui-dev-results.json')}]],
  outputDir:join(output,'ui-dev-test-results'),
  use:{headless:true,serviceWorkers:'block',locale:'pt-BR',timezoneId:'America/Sao_Paulo',
    screenshot:'only-on-failure',trace:'off',video:'off',acceptDownloads:true},
  projects:['chromium','webkit'].flatMap(browserName=>[320,390,1440].map(width=>({
    name:`${browserName}-${width}`,use:{browserName:browserName as 'chromium'|'webkit',viewport:{width,height:1000}},
  }))),
});
