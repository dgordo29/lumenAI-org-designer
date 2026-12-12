// Production dependencies for the console handlers: Netlify Blobs (strong consistency), the
// generated manifests (bundled at build time by scripts/build-agents-manifest.mjs), the Claude
// client on ANTHROPIC_API_KEY_CONSOLE and the GitHub PAT config. Built per request so env changes
// and the CONSOLE_ENABLED kill switch apply at once.
import serverManifestJson from '../_generated/agents.server.json' with { type: 'json' };
import publicManifestJson from '../_generated/agents.public.json' with { type: 'json' };
import { blobsKV } from './console-store.ts';
import { anthropicFromEnv, loadServerManifest, type ServerManifest } from './console-chat.ts';
import { githubConfigFromEnv } from './github.ts';
import type { ConsoleDeps } from './console-handlers.ts';

let manifest: ServerManifest | null = null;

export function productionDeps(opts: { chat?: boolean } = {}): ConsoleDeps {
  const deps: ConsoleDeps = {
    kv: blobsKV('console'),
    spendKv: blobsKV('spend'),
    publicManifest: publicManifestJson,
    github: () => githubConfigFromEnv(),
  };
  if (opts.chat && process.env.CONSOLE_ENABLED === 'true') {
    try {
      manifest ??= loadServerManifest(serverManifestJson);
      let proposals: { github: ReturnType<typeof githubConfigFromEnv> } | null = null;
      try { proposals = { github: githubConfigFromEnv() }; } catch { proposals = null; }
      deps.chat = { manifest, stream: anthropicFromEnv(), proposals };
    } catch (e) {
      console.error(JSON.stringify({ event: 'console_chat_misconfigured', name: (e as Error)?.name }));
    }
  }
  return deps;
}
