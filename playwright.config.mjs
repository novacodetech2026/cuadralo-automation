import { defineConfig } from '@playwright/test';
export default defineConfig({
 testDir:'./tests',testMatch:'**/*.spec.mjs',
 webServer:{command:'npx vite --host 127.0.0.1 --port 3000',url:'http://127.0.0.1:3000',reuseExistingServer:!process.env.CI,
 env:{VITE_SUPABASE_URL:'https://xtumewhjfajrwgadzysi.supabase.co',VITE_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_isolated_test_fixture'}},
});
