// Input guard for the browser bundle (owner: software-architect; reviewer: security-engineer). Rook W3-01.
//
// Why: src/** is editable from the Agent Console (D-12), and on the Free plan every env var, secrets
// included, is visible to the Netlify build (D-13, D-34). esbuild will inline ANY readable file a source
// imports, e.g. `import env from '/proc/self/environ' with { type: 'bytes' }`, into a public JS file.
// The text secret scan in build-web.mjs can't see a base64 (`bytes`) copy. So the bundle may only read
// files from an allow-list of repo roots, and the check runs in esbuild's onLoad, BEFORE the file is read.
import path from 'node:path';

/** Repo-relative roots the browser bundle may read. Everything else (absolute paths, /proc, .env, data/) fails. */
export const WEB_INPUT_ROOTS = ['src/web/', 'node_modules/'];
/** Server files the browser may share (types and zod schemas only; no secrets, no I/O). */
export const WEB_SHARED_SERVER_FILES = [/^netlify\/functions\/_lib\/contracts\.ts$/, /^netlify\/functions\/_lib\/schemas\/[a-z0-9-]+\.ts$/];

/** Returns null when `absPath` may be bundled, or a reason string. */
export function webInputProblem(absPath, root) {
  if (typeof absPath !== 'string' || !path.isAbsolute(absPath)) return `not an absolute file path: ${String(absPath)}`;
  const rel = path.relative(root, absPath).split(path.sep).join('/');
  if (rel === '' || rel.startsWith('../') || rel === '..' || path.isAbsolute(rel)) return `outside the repository: ${absPath}`;
  if (rel.split('/').some((s) => s === '.env' || s.startsWith('.env.'))) return `env file: ${rel}`;
  if (WEB_INPUT_ROOTS.some((r) => rel.startsWith(r))) return null;
  if (WEB_SHARED_SERVER_FILES.some((re) => re.test(rel))) return null;
  return `not an allowed browser source (${WEB_INPUT_ROOTS.join(', ')}): ${rel}`;
}

/** esbuild plugin: fail the build on any load outside the allow-list (runs before esbuild reads the file). */
export function webInputGuardPlugin(root) {
  return {
    name: 'lumenai-web-input-guard',
    setup(b) {
      b.onLoad({ filter: /.*/ }, (args) => {
        if (args.namespace !== 'file') return { errors: [{ text: `lumenai: non-file module ${args.namespace}:${args.path}` }] };
        const problem = webInputProblem(args.path, root);
        return problem ? { errors: [{ text: `lumenai web bundle (W3-01): ${problem}` }] } : undefined;
      });
    },
  };
}
