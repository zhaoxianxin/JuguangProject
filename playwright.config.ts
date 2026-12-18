import {defineConfig} from '@playwright/test';
export default defineConfig({testDir:'tests/e2e',timeout:45000,use:{headless:true,screenshot:'only-on-failure',trace:'retain-on-failure'},reporter:'list',outputDir:'.local/playwright-results'});
