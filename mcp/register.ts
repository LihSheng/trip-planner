/**
 * Lets plain Node (22.18 or later) run the MCP server straight from the TypeScript sources.
 * The app code in src/ imports relative files without an extension, as Vite allows.
 * Node needs the extension, so this hook tries `<specifier>.ts` first.
 *
 * Use: node --import ./mcp/register.ts mcp/stdio.ts
 */
import { registerHooks } from 'node:module';

const RELATIVE = /^\.{1,2}\//;
const HAS_EXTENSION = /\.(?:[cm]?[jt]sx?|json)$/;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (RELATIVE.test(specifier) && !HAS_EXTENSION.test(specifier)) {
      try {
        return nextResolve(`${specifier}.ts`, context);
      } catch {
        // Not a .ts file. Let Node resolve the specifier as it is.
      }
    }
    return nextResolve(specifier, context);
  },
});
