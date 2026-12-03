import {defineConfig} from 'vite';
export default defineConfig({publicDir: process.env.FOLEGO_BROWSER_OUT ? false : 'public',server:{proxy:{'/api':{target:'http://127.0.0.1:4318',changeOrigin:true}}}, build:{target:'es2022',outDir:process.env.FOLEGO_BROWSER_OUT||'dist',rollupOptions:{input:'browser.html'}}});
