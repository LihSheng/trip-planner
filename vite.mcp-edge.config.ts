/**
 * Bundles the remote MCP server (mcp/edge.ts) for Supabase Edge Functions:
 *   npm run mcp:edge:build  ->  supabase/functions/trip-planner-mcp/dist/edge.js
 * Everything is in the one file (the SDK, zod, the app code and the plan-trip skill text),
 * so the function needs no npm install and no import map. Node built-ins stay as `node:` imports,
 * which Deno provides.
 */
import { defineConfig } from 'vite';

export default defineConfig({
  // The bundle must not pick up VITE_* settings from a local .env file: the function uses the
  // project in src/lib/supabaseConfig.ts, the same as the website on GitHub Pages.
  envDir: false,
  publicDir: false,
  resolve: {
    // Web-standard builds of the MCP SDK (the Cloudflare Workers ones), which Deno can run.
    conditions: ['workerd', 'worker', 'module', 'import', 'default'],
  },
  ssr: {
    noExternal: true,
    target: 'webworker',
    resolve: {
      conditions: ['workerd', 'worker', 'module', 'import', 'default'],
      externalConditions: ['workerd', 'worker'],
    },
  },
  build: {
    ssr: 'mcp/edge.ts',
    outDir: 'supabase/functions/trip-planner-mcp/dist',
    emptyOutDir: true,
    target: 'es2022',
    minify: false,
    sourcemap: false,
    copyPublicDir: false,
    rollupOptions: {
      output: { format: 'es', entryFileNames: 'edge.js' },
    },
  },
});
