import {defineConfig} from '@playwright/test';
import original from './playwright.saas-local-regression.config.ts';
export default defineConfig(original,{
 testMatch:'saas-ui-compat.spec.ts',
 reporter:[['list'],['json',{outputFile:'qa/saas-ui-compat/results.json'}]],
 outputDir:'qa/saas-ui-compat/artifacts',
});
