import { describe, expect, it } from 'vitest';
import {
  AIOrchestratorError,
  AIProviderConfigSchema,
  APPLE_CRAFT_IDENTITY,
  SYSTEM_TOPICS,
  SYSTEM_TOPIC_IDS,
  callProviderChat,
  classifyBookmarksBatch,
  createDemoDataset,
  detectLocalOllama,
  embedTexts,
  generateThemePatch,
  normalizeVector,
} from '../../index.js';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('provider wire formats & Ollama detection', () => {
  it('calls OpenAI chat & embeddings endpoints and L2-normalizes vectors', async () => {
    const calls: Array<{ url: string; headers: Headers; body: unknown }> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ url, headers, body });

      if (url.endsWith('/chat/completions')) {
        return jsonResponse({ choices: [{ message: { content: '{"ok":true}' } }] });
      }
      return jsonResponse({
        data: [
          { index: 1, embedding: [0, 3, 4] },
          { index: 0, embedding: [3, 4, 0] },
        ],
      });
    };

    const config = AIProviderConfigSchema.parse({ provider: 'openai', enabled: true });

    const chat = await callProviderChat(
      config,
      { apiKey: 'sk-openai-test' },
      { systemPrompt: 'sys', userPrompt: 'usr', jsonMode: true },
      { fetchImpl },
    );
    expect(chat.text).toBe('{"ok":true}');
    expect(calls[0]?.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(calls[0]?.headers.get('Authorization')).toBe('Bearer sk-openai-test');

    const embeddings = await embedTexts(
      ['first', 'second'],
      config,
      { apiKey: 'sk-openai-test' },
      { fetchImpl },
    );
    expect(embeddings.vectors).toHaveLength(2);
    const v0 = embeddings.vectors[0]!;
    const norm0 = Math.hypot(v0[0]!, v0[1]!, v0[2]!);
    expect(norm0).toBeCloseTo(1, 5);
    expect(v0[0]).toBeCloseTo(0.6, 5);
    expect(v0[1]).toBeCloseTo(0.8, 5);
  });

  it('sends Gemini key exclusively in x-goog-api-key header (never in URL)', async () => {
    const calls: Array<{ url: string; headers: Headers }> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      calls.push({ url, headers: new Headers(init?.headers) });
      if (url.includes(':generateContent')) {
        return jsonResponse({
          candidates: [{ content: { parts: [{ text: '{"items":[]}' }] } }],
        });
      }
      return jsonResponse({
        embeddings: [{ values: [1, 0, 0] }],
      });
    };

    const config = AIProviderConfigSchema.parse({ provider: 'gemini', enabled: true });
    const secret = 'AIzaTestSecretKey12345';

    await callProviderChat(
      config,
      { apiKey: secret },
      { systemPrompt: 'sys', userPrompt: 'usr', jsonMode: true },
      { fetchImpl },
    );
    await embedTexts(['hello'], config, { apiKey: secret }, { fetchImpl });

    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.url).not.toContain(secret);
      expect(call.url).not.toContain('?key=');
      expect(call.headers.get('x-goog-api-key')).toBe(secret);
    }
    expect(calls[1]?.url).toContain(':batchEmbedContents');
  });

  it('calls Anthropic messages with required headers and rejects embeddings capability', async () => {
    let seenHeaders: Headers | undefined;
    const fetchImpl: typeof fetch = async (_input, init) => {
      seenHeaders = new Headers(init?.headers);
      return jsonResponse({ content: [{ type: 'text', text: 'hello from claude' }] });
    };

    const config = AIProviderConfigSchema.parse({ provider: 'anthropic', enabled: true });
    const res = await callProviderChat(
      config,
      { apiKey: 'sk-ant-test' },
      { systemPrompt: 'sys', userPrompt: 'usr' },
      { fetchImpl },
    );

    expect(res.text).toBe('hello from claude');
    expect(seenHeaders?.get('x-api-key')).toBe('sk-ant-test');
    expect(seenHeaders?.get('anthropic-version')).toBe('2023-06-01');

    await expect(
      embedTexts(['test'], config, { apiKey: 'sk-ant-test' }, { fetchImpl }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_CAPABILITY' });
  });

  it('sends OpenRouter attribution headers on /chat/completions', async () => {
    let seenHeaders: Headers | undefined;
    const fetchImpl: typeof fetch = async (_input, init) => {
      seenHeaders = new Headers(init?.headers);
      return jsonResponse({ choices: [{ message: { content: 'ok' } }] });
    };

    const config = AIProviderConfigSchema.parse({ provider: 'openrouter', enabled: true });
    await callProviderChat(
      config,
      { apiKey: 'sk-or-test' },
      { systemPrompt: 'sys', userPrompt: 'usr' },
      { fetchImpl },
    );

    expect(seenHeaders?.get('HTTP-Referer')).toBe('https://github.com/xt3jas/Tessel');
    expect(seenHeaders?.get('X-Title')).toBe('Tessel');
  });

  it('runs Ollama chat & embeddings without an API key and detects local daemon safely', async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/api/tags')) {
        return jsonResponse({
          models: [{ name: 'llama3.2' }, { name: 'nomic-embed-text' }],
        });
      }
      if (url.endsWith('/api/chat')) {
        return jsonResponse({ message: { content: '{"status":"ok"}' } });
      }
      return jsonResponse({ embeddings: [[0, 6, 8]] });
    };

    const detected = await detectLocalOllama(undefined, { fetchImpl });
    expect(detected).toEqual({
      available: true,
      models: ['llama3.2', 'nomic-embed-text'],
    });

    const unreachable = await detectLocalOllama(undefined, {
      fetchImpl: async () => {
        throw new Error('ECONNREFUSED');
      },
    });
    expect(unreachable).toEqual({ available: false, models: [] });

    const config = AIProviderConfigSchema.parse({ provider: 'ollama', enabled: true });
    const chat = await callProviderChat(
      config,
      {},
      { systemPrompt: 'sys', userPrompt: 'usr', jsonMode: true },
      { fetchImpl },
    );
    expect(chat.text).toBe('{"status":"ok"}');

    const embedded = await embedTexts(['local'], config, {}, { fetchImpl });
    expect(embedded.vectors[0]![1]).toBeCloseTo(0.6, 5);
    expect(embedded.vectors[0]![2]).toBeCloseTo(0.8, 5);
  });

  it('keeps zero-norm vector as all zeros in normalizeVector', () => {
    expect(Array.from(normalizeVector([0, 0, 0]))).toEqual([0, 0, 0]);
  });
});

describe('classifyBookmarksBatch', () => {
  it('parses fenced JSON, resolves topic slugs, normalizes tags, and drops hallucinated IDs', async () => {
    const demo = createDemoDataset();
    const subset = demo.bookmarks.slice(0, 2);
    let fetchCount = 0;

    const fetchImpl: typeof fetch = async () => {
      fetchCount++;
      return jsonResponse({
        choices: [
          {
            message: {
              content: [
                '```json',
                JSON.stringify({
                  items: [
                    {
                      bookmarkId: subset[0]!.id,
                      topicSlug: 'essays-reading',
                      tags: ['#Local_First', 'SQLite', 'sqlite', 'A', 'B', 'C', 'D'],
                      summary: '  A crisp summary of local-first architecture.  ',
                    },
                    {
                      bookmarkId: subset[1]!.id,
                      topicSlug: 'invented-topic-slug',
                      tags: ['Tauri 2', 'Rust!'],
                      summary: 'Tauri desktop shell overview.',
                    },
                    {
                      bookmarkId: '00000000-0000-4000-8000-999999999999',
                      topicSlug: 'dev-tools',
                      tags: ['hallucinated'],
                      summary: 'Should be filtered out.',
                    },
                  ],
                }),
                '```',
              ].join('\n'),
            },
          },
        ],
      });
    };

    const config = AIProviderConfigSchema.parse({ provider: 'openai', enabled: true });

    const empty = await classifyBookmarksBatch([], SYSTEM_TOPICS, config, { apiKey: 'sk-test' }, { fetchImpl });
    expect(empty).toEqual([]);
    expect(fetchCount).toBe(0);

    const results = await classifyBookmarksBatch(
      subset,
      SYSTEM_TOPICS,
      config,
      { apiKey: 'sk-test' },
      { fetchImpl },
    );

    expect(results).toHaveLength(2);
    expect(results[0]).toEqual({
      bookmarkId: subset[0]!.id,
      topicId: SYSTEM_TOPIC_IDS['essays-reading'],
      topicSlug: 'essays-reading',
      tags: ['local-first', 'sqlite', 'a', 'b', 'c'],
      summary: 'A crisp summary of local-first architecture.',
    });
    expect(results[1]).toEqual({
      bookmarkId: subset[1]!.id,
      topicId: null,
      topicSlug: null,
      tags: ['tauri-2', 'rust'],
      summary: 'Tauri desktop shell overview.',
    });
  });
});

describe('generateThemePatch', () => {
  it('returns validated immutable previewPack from natural language prompt', async () => {
    const fetchImpl: typeof fetch = async () =>
      jsonResponse({
        choices: [
          {
            message: {
              content: JSON.stringify({
                reasoning: 'Warm Japanese stationery paper palette with serif titles.',
                patch: {
                  name: 'Kyoto Paper',
                  surfaces: {
                    canvasBg: '#F8F4EC',
                    accent: '#B45309',
                  },
                  typography: {
                    headingFont: 'newsreader',
                  },
                  layout: {
                    defaultFeedView: 'masonry',
                  },
                },
              }),
            },
          },
        ],
      });

    const config = AIProviderConfigSchema.parse({ provider: 'openai', enabled: true });
    const baseBefore = APPLE_CRAFT_IDENTITY.surfaces.canvasBg;

    const result = await generateThemePatch(
      APPLE_CRAFT_IDENTITY,
      'Make it feel like warm Japanese stationery paper with serif headings',
      config,
      { apiKey: 'sk-test' },
      { fetchImpl },
    );

    expect(result.reasoning).toContain('Japanese stationery');
    expect(result.previewPack.name).toBe('Kyoto Paper');
    expect(result.previewPack.surfaces.canvasBg).toBe('#F8F4EC');
    expect(result.previewPack.typography.headingFont).toBe('newsreader');
    expect(result.previewPack.layout.defaultFeedView).toBe('masonry');
    expect(APPLE_CRAFT_IDENTITY.surfaces.canvasBg).toBe(baseBefore);
  });

  it('rejects hallucinated keys and unsafe customCss with VALIDATION_ERROR', async () => {
    const badKeyFetch: typeof fetch = async () =>
      jsonResponse({
        choices: [
          {
            message: {
              content: JSON.stringify({
                reasoning: 'Attempting unknown key.',
                patch: { injectedJs: 'alert(1)' },
              }),
            },
          },
        ],
      });

    const unsafeCssFetch: typeof fetch = async () =>
      jsonResponse({
        choices: [
          {
            message: {
              content: JSON.stringify({
                reasoning: 'Attempting external CSS import.',
                patch: { customCss: '@import url("https://evil.example/a.css");' },
              }),
            },
          },
        ],
      });

    const config = AIProviderConfigSchema.parse({ provider: 'openai', enabled: true });

    await expect(
      generateThemePatch(APPLE_CRAFT_IDENTITY, 'Inject field', config, { apiKey: 'sk-test' }, { fetchImpl: badKeyFetch }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    await expect(
      generateThemePatch(APPLE_CRAFT_IDENTITY, 'Add font', config, { apiKey: 'sk-test' }, { fetchImpl: unsafeCssFetch }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });
});

describe('guardrails & error handling', () => {
  it('enforces PROVIDER_DISABLED, MISSING_API_KEY, and HTTP_ERROR without leaking keys', async () => {
    await expect(
      callProviderChat(
        AIProviderConfigSchema.parse({ provider: 'none', enabled: false }),
        {},
        { systemPrompt: 's', userPrompt: 'u' },
      ),
    ).rejects.toMatchObject({ code: 'PROVIDER_DISABLED' });

    await expect(
      callProviderChat(
        AIProviderConfigSchema.parse({ provider: 'openai', enabled: true }),
        {},
        { systemPrompt: 's', userPrompt: 'u' },
      ),
    ).rejects.toMatchObject({ code: 'MISSING_API_KEY' });

    const secret = 'sk-super-secret-do-not-leak';
    const failingFetch: typeof fetch = async () =>
      new Response('Unauthorized', { status: 401 });

    try {
      await callProviderChat(
        AIProviderConfigSchema.parse({ provider: 'openai', enabled: true }),
        { apiKey: secret },
        { systemPrompt: 's', userPrompt: 'u' },
        { fetchImpl: failingFetch },
      );
      expect.unreachable('Expected HTTP_ERROR');
    } catch (err) {
      expect(err).toBeInstanceOf(AIOrchestratorError);
      const aiErr = err as AIOrchestratorError;
      expect(aiErr.code).toBe('HTTP_ERROR');
      expect(aiErr.status).toBe(401);
      expect(aiErr.message).not.toContain(secret);
    }
  });
});
