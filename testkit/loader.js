// Module resolution hook: "/shared/x.js" is served from src/shared, any other "/x.js" from public/.
const root = new URL('../', import.meta.url);

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('/shared/')) return nextResolve(new URL(`src${specifier}`, root).href, context);
  if (/^\/[\w.-]+\.js$/.test(specifier)) return nextResolve(new URL(`public${specifier}`, root).href, context);
  return nextResolve(specifier, context);
}
