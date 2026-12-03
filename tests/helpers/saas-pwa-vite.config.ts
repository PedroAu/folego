import { defineConfig } from 'vite';
// QA shell only: no Cloudflare plugin, env files, proxy, D1 or existing personal server.
export default defineConfig({ root:process.cwd(),envDir:false,publicDir:false,define:{'import.meta.env.VITE_HOSTED_BUILD':JSON.stringify('1')},server:{host:'127.0.0.1',port:5189,strictPort:true},cacheDir:'node_modules/.vite-saas-qa' });
