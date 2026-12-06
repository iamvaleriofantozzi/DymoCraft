import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  use: { browserName: "webkit", baseURL: "http://localhost:1420", viewport: { width: 1160, height: 760 } },
  webServer: { command: "pnpm dev", url: "http://localhost:1420", reuseExistingServer: true },
});
