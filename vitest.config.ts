import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/tests/**/*.test.ts"],
    exclude: ["src/tests/integration/**"],
  },
  resolve: {
    alias: {
      "@": path.resolve("./src"),
    },
  },
});
