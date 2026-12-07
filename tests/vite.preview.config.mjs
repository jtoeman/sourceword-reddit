// Local layout preview: the real client and the real /api routes, with Reddit and Redis stubbed.
// npm run preview:local, then open http://localhost:5199/splash.html or /game.html
import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

function localApi() {
  return {
    name: "local-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith("/api/")) return next();
        const { api } = await server.ssrLoadModule(`${root}/src/server/routes/api.ts`);
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const body = chunks.length ? Buffer.concat(chunks) : undefined;
        const response = await api.request(req.url.slice(4), { method: req.method, headers: req.headers, body });
        res.statusCode = response.status;
        res.setHeader("Content-Type", response.headers.get("Content-Type") ?? "application/json");
        res.end(Buffer.from(await response.arrayBuffer()));
      });
    },
  };
}

export default defineConfig({
  root: `${root}/src/client`,
  plugins: [localApi()],
  resolve: {
    alias: {
      "@devvit/web/server": `${root}/tests/stubs/devvit-server.ts`,
      "@devvit/web/client": `${root}/tests/stubs/devvit-client.ts`,
    },
  },
  ssr: { noExternal: true },
  server: { port: 5199, strictPort: true },
});
