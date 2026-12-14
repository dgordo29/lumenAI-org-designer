// The Anthropic client used for crew steps (D-21, D-41, D-42).
// - maxRetries 0 and a 24 s timeout (D-49, inside Netlify's 30 s limit): one attempt never runs past it; our step runner retries.
// - baseURL pinned to https://api.anthropic.com, and we refuse to start when ANTHROPIC_BASE_URL is
//   set, so Netlify's AI Gateway can never bill model use in credits or receive our key.
// - The key comes from the ANTHROPIC_API_KEY env var (diagnostics workspace), set in the Netlify UI.
import Anthropic from '@anthropic-ai/sdk';
import { ANTHROPIC_BASE_URL, CrewConfigError, SDK_MAX_RETRIES, SDK_TIMEOUT_MS } from './config.ts';

/** The slice of the SDK the runner uses; tests pass a mock with the same shape. */
export interface MessagesClient {
  messages: {
    create(body: Anthropic.MessageCreateParamsNonStreaming, options?: Anthropic.RequestOptions): PromiseLike<Anthropic.Message>;
  };
}

export function createCrewClient(env: Record<string, string | undefined> = process.env): MessagesClient {
  if (env.ANTHROPIC_BASE_URL) throw new CrewConfigError('ANTHROPIC_BASE_URL must not be set (D-42)');
  const apiKey = env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new CrewConfigError('ANTHROPIC_API_KEY is not set');
  return new Anthropic({ apiKey, baseURL: ANTHROPIC_BASE_URL, timeout: SDK_TIMEOUT_MS, maxRetries: SDK_MAX_RETRIES });
}
