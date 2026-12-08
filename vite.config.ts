import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [react()],
  base: "./",
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  // Packaging writes to release/ (locked files crash the watcher) and bundled-skills/ holds thousands of files.
  server: { port: 5183, strictPort: true, watch: { ignored: ["**/release/**", "**/bundled-skills/**"] } },
  build: { outDir: "dist", emptyOutDir: true },
});
