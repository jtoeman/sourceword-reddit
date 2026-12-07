import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
export default defineConfig({
  root,
  logLevel: "warn",
  resolve: { alias: { "@devvit/web/server": `${root}/tests/stubs/devvit-server.ts` } },
  build: {
    ssr: `${root}/tests/smoke.ts`,
    outDir: `${root}/.cache/smoke`,
    emptyOutDir: true,
    rollupOptions: { output: { entryFileNames: "smoke.mjs", format: "esm" } },
  },
  ssr: { noExternal: true },
});
