import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/tests/integration/**/*.test.ts"],
    // Sequential runs: the seed mutates one shared test database.
    fileParallelism: false,
    hookTimeout: 30000,
    testTimeout: 30000,
    setupFiles: ["./src/tests/integration/setup.ts"],
  },
  resolve: {
    alias: {
      "@": path.resolve("./src"),
    },
  },
  esbuild: {
    jsx: "automatic",
  },
});
