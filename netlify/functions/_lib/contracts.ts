// Barrel for every shared contract (owner: software-architect). Schemas live in ./schemas/ (D-31).
// Server code: import schemas from here. Browser code (src/web): `import type { ... }` ONLY, so zod and
// enforcing code never reach the browser bundle.
export * from './schemas/common.ts';
export * from './schemas/run.ts';
export * from './schemas/report.ts';
export * from './schemas/api.ts';
