// The unit tests run the app's .ts files directly with Node (npm run test:unit). The app imports its own files
// without an extension, as Angular does; this lets Node find them, trying ".ts" for a relative import with none.
import { registerHooks } from 'node:module';

// The backend's plain data the app shares (family/recipes/, read by demo/demo-recipes.ts) is written as ES modules but
// sits in a CommonJS package, so it's loaded as one here, as Angular's build does.
const asModule = (r) => (r.url.includes('/packages/backend/src/') && r.url.endsWith('.ts') ? { ...r, format: 'module-typescript' } : r);

registerHooks({
  resolve(specifier, context, next) {
    if (/^\.\.?\//.test(specifier) && !/\.[cm]?[jt]s$/.test(specifier)) {
      try { return asModule(next(specifier + '.ts', context)); } catch { /* not a .ts file: as it was */ }
    }
    return asModule(next(specifier, context));
  },
});
