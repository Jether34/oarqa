import { defineConfig } from "@playwright/test";
export default defineConfig({testDir:"./tests",testMatch:"**/*.spec.ts",use:{baseURL:process.env.DEMO_URL??"http://127.0.0.1:3001"},reporter:"list",timeout:15000});
