import {defineConfig} from '@playwright/test';
import {join,isAbsolute} from 'node:path';
import {randomUUID} from 'node:crypto';
import {fstatSync,readSync} from 'node:fs';
import {H5_MANIFEST,H5_ARTIFACT} from './tests/helpers/saas-hosted-h5-r2-freeze.mjs';

// `--list` skips globalSetup, so consume the runner's one-use preflight receipt
// before Playwright discovers tests. An environment value alone cannot skip it.
function requireRunnerAttestation(): void {
  try {
    const channel = fstatSync(3);
    if (typeof H5_MANIFEST !== 'string' || !/^[a-f0-9]{64}$/.test(H5_MANIFEST)
      || typeof H5_ARTIFACT !== 'string' || !isAbsolute(H5_ARTIFACT)
      || !(channel.isFIFO() || channel.isSocket())) throw new Error('unavailable');
    const buffer = Buffer.alloc(1024);
    let data = '';
    while (data.length <= 1024) {
      const count = readSync(3, buffer, 0, buffer.length, null);
      if (count === 0) break;
      data += buffer.toString('utf8', 0, count);
    }
    if (data.length > 1024 || !data.endsWith('\n')) throw new Error('receipt');
    const receipt: unknown = JSON.parse(data);
    if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)) throw new Error('receipt');
    const value = receipt as Record<string, unknown>;
    if (Object.keys(value).sort().join(',') !== 'manifestHash,nonce,parentPid,preflightDigest,protocol'
      || value.protocol !== 'folego-h5-r2-preflight-v1'
      || value.manifestHash !== H5_MANIFEST
      || value.parentPid !== process.ppid
      || typeof value.nonce !== 'string' || !/^[a-f0-9]{64}$/.test(value.nonce)
      || typeof value.preflightDigest !== 'string' || !/^[a-f0-9]{64}$/.test(value.preflightDigest)) throw new Error('receipt');
  } catch {
    throw new Error('H5_R2_RUNNER_ATTESTATION_REQUIRED');
  }
}
requireRunnerAttestation();
const output=process.env.FOLEGO_H5_R2_OUTPUT??join('qa/saas-01-hosted-h5-checkpoint',`r2-ui-dev-${Date.now()}-${randomUUID().slice(0,8)}`);

// Dedicated H5 inventory. No legacy suites, Vite server or pre-existing browser session.
export default defineConfig({
  testDir:'./tests',testMatch:'saas-hosted-h5-r2.spec.ts',
  globalSetup:'./tests/helpers/saas-hosted-h5-r2-fixture.ts',
  workers:1,fullyParallel:false,retries:0,timeout:120_000,expect:{timeout:5_000},
  reporter:[['list'],['json',{outputFile:join(output,'ui-dev-results.json')}]],
  outputDir:join(output,'ui-dev-test-results'),
  use:{headless:true,serviceWorkers:'block',locale:'pt-BR',timezoneId:'America/Sao_Paulo',
    screenshot:'only-on-failure',trace:'off',video:'off',acceptDownloads:true},
  projects:['chromium','webkit'].flatMap(browserName=>[320,390,1440].map(width=>({
    name:`${browserName}-${width}`,use:{browserName:browserName as 'chromium'|'webkit',viewport:{width,height:1000}},
  }))),
});
