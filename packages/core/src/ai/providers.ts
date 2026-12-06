import type { AIProviderConfig, AIProviderId } from '../schemas/config.js';

export type AIErrorCode =
  | 'PROVIDER_DISABLED'
  | 'MISSING_API_KEY'
  | 'UNSUPPORTED_CAPABILITY'
  | 'HTTP_ERROR'
  | 'INVALID_JSON_RESPONSE'
  | 'VALIDATION_ERROR';

export class AIOrchestratorError extends Error {
  readonly code: AIErrorCode;
  readonly status?: number;

  constructor(code: AIErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'AIOrchestratorError';
    this.code = code;
    if (status !== undefined) {
      this.status = status;
    }
  }
}

/** Ephemeral call-time credentials fetched from OS Keychain (never stored in config). */
export interface AIRuntimeCredentials {
  apiKey?: string;
}

export interface AIRequestOptions {
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}

export interface ChatCompletionRequest {
  systemPrompt: string;
  userPrompt: string;
  jsonMode?: boolean;
  temperature?: number;
  maxTokens?: number;
}

export type ActiveAIProviderId = Exclude<AIProviderId, 'none'>;

export interface ProviderDefaults {
  baseUrl: string;
  chatModel: string;
  embeddingModel?: string;
  requiresApiKey: boolean;
  supportsEmbeddings: boolean;
}

export const PROVIDER_DEFAULTS: Readonly<Record<ActiveAIProviderId, ProviderDefaults>> = {
  openai: {
    baseUrl: 'https://api.openai.com/v1',
    chatModel: 'gpt-4o-mini',
    embeddingModel: 'text-embedding-3-small',
    requiresApiKey: true,
    supportsEmbeddings: true,
  },
  gemini: {
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    chatModel: 'gemini-2.5-flash',
    embeddingModel: 'text-embedding-004',
    requiresApiKey: true,
    supportsEmbeddings: true,
  },
  anthropic: {
    baseUrl: 'https://api.anthropic.com/v1',
    chatModel: 'claude-3-5-haiku-latest',
    requiresApiKey: true,
    supportsEmbeddings: false,
  },
  openrouter: {
    baseUrl: 'https://openrouter.ai/api/v1',
    chatModel: 'google/gemini-2.5-flash',
    embeddingModel: 'openai/text-embedding-3-small',
    requiresApiKey: true,
    supportsEmbeddings: true,
  },
  ollama: {
    baseUrl: 'http://localhost:11434',
    chatModel: 'llama3.2',
    embeddingModel: 'nomic-embed-text',
    requiresApiKey: false,
    supportsEmbeddings: true,
  },
};

function resolveFetch(options?: AIRequestOptions): typeof fetch {
  const impl = options?.fetchImpl ?? globalThis.fetch;
  if (typeof impl !== 'function') {
    throw new AIOrchestratorError('UNSUPPORTED_CAPABILITY', 'Global fetch is unavailable.');
  }
  return impl;
}

function stripTrailingSlashes(url: string): string {
  return url.replace(/\/+$/, '');
}

function assertProviderReady(
  config: AIProviderConfig,
  credentials: AIRuntimeCredentials,
): { provider: ActiveAIProviderId; defaults: ProviderDefaults; baseUrl: string; apiKey: string } {
  if (!config.enabled || config.provider === 'none') {
    throw new AIOrchestratorError('PROVIDER_DISABLED', 'AI provider is disabled.');
  }

  const provider = config.provider;
  const defaults = PROVIDER_DEFAULTS[provider];
  const apiKey = credentials.apiKey?.trim() ?? '';

  if (defaults.requiresApiKey && !apiKey) {
    throw new AIOrchestratorError(
      'MISSING_API_KEY',
      `An API key from OS Keychain is required for provider "${provider}".`,
    );
  }

  const baseUrl = stripTrailingSlashes(config.baseUrl ?? defaults.baseUrl);
  return { provider, defaults, baseUrl, apiKey };
}

async function readJsonOrThrow(
  response: Response,
  provider: ActiveAIProviderId,
): Promise<unknown> {
  if (!response.ok) {
    let detail = '';
    try {
      const text = await response.text();
      detail = text.slice(0, 240);
    } catch {
      detail = '';
    }
    throw new AIOrchestratorError(
      'HTTP_ERROR',
      `Provider "${provider}" returned HTTP ${response.status}${detail ? `: ${detail}` : ''}`,
      response.status,
    );
  }

  try {
    return await response.json();
  } catch {
    throw new AIOrchestratorError(
      'INVALID_JSON_RESPONSE',
      `Provider "${provider}" returned invalid JSON.`,
    );
  }
}

/** L2-normalizes a numeric embedding vector into a Float32Array (zero vector stays zero). */
export function normalizeVector(values: readonly number[]): Float32Array {
  const out = new Float32Array(values.length);
  let sumSq = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i] ?? 0;
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq);
  if (norm === 0) {
    return out;
  }
  for (let i = 0; i < values.length; i++) {
    out[i] = (values[i] ?? 0) / norm;
  }
  return out;
}

/** Probes a local Ollama daemon for availability and installed model names without throwing. */
export async function detectLocalOllama(
  baseUrl = PROVIDER_DEFAULTS.ollama.baseUrl,
  options: AIRequestOptions = {},
): Promise<{ available: boolean; models: string[] }> {
  try {
    const fetchFn = resolveFetch(options);
    const url = `${stripTrailingSlashes(baseUrl)}/api/tags`;
    const response = await fetchFn(url, {
      method: 'GET',
      signal: options.signal,
    });
    if (!response.ok) {
      return { available: false, models: [] };
    }
    const data = (await response.json()) as {
      models?: Array<{ name?: string; model?: string }>;
    };
    const models = (data.models ?? [])
      .map((m) => m.name ?? m.model ?? '')
      .filter((name): name is string => Boolean(name));
    return { available: true, models };
  } catch {
    return { available: false, models: [] };
  }
}

/** Executes a single-turn chat completion directly against the configured BYOK provider. */
export async function callProviderChat(
  config: AIProviderConfig,
  credentials: AIRuntimeCredentials,
  request: ChatCompletionRequest,
  options: AIRequestOptions = {},
): Promise<{ text: string; model: string }> {
  const { provider, defaults, baseUrl, apiKey } = assertProviderReady(config, credentials);
  const fetchFn = resolveFetch(options);
  const model = config.model ?? defaults.chatModel;
  const temperature = request.temperature ?? 0.2;
  const maxTokens = request.maxTokens ?? 2048;

  switch (provider) {
    case 'openai':
    case 'openrouter': {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      };
      if (provider === 'openrouter') {
        headers['HTTP-Referer'] = 'https://github.com/xt3jas/Tessel';
        headers['X-Title'] = 'Tessel';
      }

      const response = await fetchFn(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        signal: options.signal,
        body: JSON.stringify({
          model,
          temperature,
          max_tokens: maxTokens,
          ...(request.jsonMode ? { response_format: { type: 'json_object' } } : {}),
          messages: [
            { role: 'system', content: request.systemPrompt },
            { role: 'user', content: request.userPrompt },
          ],
        }),
      });

      const payload = (await readJsonOrThrow(response, provider)) as {
        choices?: Array<{ message?: { content?: string | null } }>;
      };
      const text = payload.choices?.[0]?.message?.content;
      if (typeof text !== 'string') {
        throw new AIOrchestratorError(
          'INVALID_JSON_RESPONSE',
          `Provider "${provider}" returned an empty completion.`,
        );
      }
      return { text, model };
    }

    case 'gemini': {
      const response = await fetchFn(
        `${baseUrl}/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          signal: options.signal,
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: request.systemPrompt }],
            },
            contents: [
              {
                role: 'user',
                parts: [{ text: request.userPrompt }],
              },
            ],
            generationConfig: {
              temperature,
              maxOutputTokens: maxTokens,
              ...(request.jsonMode ? { responseMimeType: 'application/json' } : {}),
            },
          }),
        },
      );

      const payload = (await readJsonOrThrow(response, provider)) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = payload.candidates?.[0]?.content?.parts?.[0]?.text;
      if (typeof text !== 'string') {
        throw new AIOrchestratorError(
          'INVALID_JSON_RESPONSE',
          'Provider "gemini" returned an empty completion.',
        );
      }
      return { text, model };
    }

    case 'anthropic': {
      const response = await fetchFn(`${baseUrl}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        signal: options.signal,
        body: JSON.stringify({
          model,
          max_tokens: maxTokens,
          temperature,
          system: request.systemPrompt,
          messages: [{ role: 'user', content: request.userPrompt }],
        }),
      });

      const payload = (await readJsonOrThrow(response, provider)) as {
        content?: Array<{ type?: string; text?: string }>;
      };
      const textBlock = payload.content?.find((block) => block.type === 'text');
      if (typeof textBlock?.text !== 'string') {
        throw new AIOrchestratorError(
          'INVALID_JSON_RESPONSE',
          'Provider "anthropic" returned an empty completion.',
        );
      }
      return { text: textBlock.text, model };
    }

    case 'ollama': {
      const response = await fetchFn(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        signal: options.signal,
        body: JSON.stringify({
          model,
          stream: false,
          ...(request.jsonMode ? { format: 'json' } : {}),
          options: { temperature },
          messages: [
            { role: 'system', content: request.systemPrompt },
            { role: 'user', content: request.userPrompt },
          ],
        }),
      });

      const payload = (await readJsonOrThrow(response, provider)) as {
        message?: { content?: string };
      };
      const text = payload.message?.content;
      if (typeof text !== 'string') {
        throw new AIOrchestratorError(
          'INVALID_JSON_RESPONSE',
          'Provider "ollama" returned an empty completion.',
        );
      }
      return { text, model };
    }
  }
}

/** Generates L2-normalized Float32 embeddings directly via the configured provider. */
export async function callProviderEmbeddings(
  config: AIProviderConfig,
  credentials: AIRuntimeCredentials,
  texts: readonly string[],
  options: AIRequestOptions = {},
): Promise<{ model: string; vectors: Float32Array[] }> {
  const { provider, defaults, baseUrl, apiKey } = assertProviderReady(config, credentials);

  if (!defaults.supportsEmbeddings) {
    throw new AIOrchestratorError(
      'UNSUPPORTED_CAPABILITY',
      `Provider "${provider}" does not expose an embeddings API.`,
    );
  }

  const embeddingModel = config.embeddingModel ?? defaults.embeddingModel;
  if (!embeddingModel) {
    throw new AIOrchestratorError(
      'UNSUPPORTED_CAPABILITY',
      `No embedding model configured for provider "${provider}".`,
    );
  }

  if (texts.length === 0) {
    return { model: embeddingModel, vectors: [] };
  }

  const fetchFn = resolveFetch(options);

  switch (provider) {
    case 'openai':
    case 'openrouter': {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      };
      if (provider === 'openrouter') {
        headers['HTTP-Referer'] = 'https://github.com/xt3jas/Tessel';
        headers['X-Title'] = 'Tessel';
      }

      const response = await fetchFn(`${baseUrl}/embeddings`, {
        method: 'POST',
        headers,
        signal: options.signal,
        body: JSON.stringify({
          model: embeddingModel,
          input: texts,
        }),
      });

      const payload = (await readJsonOrThrow(response, provider)) as {
        data?: Array<{ index: number; embedding: number[] }>;
      };
      const sorted = [...(payload.data ?? [])].sort((a, b) => a.index - b.index);
      return {
        model: embeddingModel,
        vectors: sorted.map((item) => normalizeVector(item.embedding)),
      };
    }

    case 'gemini': {
      const modelResource = embeddingModel.startsWith('models/')
        ? embeddingModel
        : `models/${embeddingModel}`;
      const modelId = embeddingModel.replace(/^models\//, '');

      const response = await fetchFn(
        `${baseUrl}/models/${encodeURIComponent(modelId)}:batchEmbedContents`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          signal: options.signal,
          body: JSON.stringify({
            requests: texts.map((text) => ({
              model: modelResource,
              content: {
                parts: [{ text }],
              },
            })),
          }),
        },
      );

      const payload = (await readJsonOrThrow(response, provider)) as {
        embeddings?: Array<{ values: number[] }>;
      };
      return {
        model: embeddingModel,
        vectors: (payload.embeddings ?? []).map((item) => normalizeVector(item.values)),
      };
    }

    case 'ollama': {
      const response = await fetchFn(`${baseUrl}/api/embed`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        signal: options.signal,
        body: JSON.stringify({
          model: embeddingModel,
          input: texts,
        }),
      });

      const payload = (await readJsonOrThrow(response, provider)) as {
        embeddings?: number[][];
      };
      return {
        model: embeddingModel,
        vectors: (payload.embeddings ?? []).map((vec) => normalizeVector(vec)),
      };
    }

    case 'anthropic':
      throw new AIOrchestratorError(
        'UNSUPPORTED_CAPABILITY',
        'Provider "anthropic" does not expose an embeddings API.',
      );
  }
}
