import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    include: ["src/**/*.test.ts"],
    coverage: { include: ["src/engine/**"], exclude: ["src/engine/**/*.test.ts", "src/engine/index.ts"] },
  },
});
