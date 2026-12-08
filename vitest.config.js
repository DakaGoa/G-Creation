import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The default cache lives in the OS temp folder, which on Windows can deny
    // writes and silently skip a whole test file.
    cacheDir: "node_modules/.vitest",
    include: ["electron/__tests__/**/*.test.js"],
    environment: "node",
  },
});
