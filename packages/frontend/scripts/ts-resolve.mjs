// The unit tests run the app's .ts files directly with Node (npm run test:unit). The app imports its own files
// without an extension, as Angular does; this lets Node find them, trying ".ts" for a relative import with none.
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, next) {
    if (/^\.\.?\//.test(specifier) && !/\.[cm]?[jt]s$/.test(specifier)) {
      try { return next(specifier + '.ts', context); } catch { /* not a .ts file: as it was */ }
    }
    return next(specifier, context);
  },
});
