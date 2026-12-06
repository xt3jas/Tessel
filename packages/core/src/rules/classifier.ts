import type { Bookmark, ContentType } from '../schemas/bookmark.js';
import { SYSTEM_TOPIC_IDS, type SystemTopicSlug } from './topics.js';

export interface DeterministicClassification {
  topicSlug: SystemTopicSlug | null;
  topicId: string | null;
  contentType: ContentType;
  suggestedTags: string[];
  summary: string;
  confidence: 'high' | 'medium' | 'low';
  matchedSignals: string[];
}

const REPO_DOMAINS = ['github.com', 'gitlab.com', 'codeberg.org', 'sr.ht'] as const;
const VIDEO_DOMAINS = ['youtube.com', 'youtu.be', 'vimeo.com', 'loom.com', 'twitch.tv'] as const;
const ARTICLE_DOMAINS = [
  'substack.com',
  'medium.com',
  'paulgraham.com',
  'arxiv.org',
  'inkandswitch.com',
  'stratechery.com',
] as const;

const DOMAIN_TOPIC_MAP: ReadonlyArray<{
  domains: readonly string[];
  topic: SystemTopicSlug;
  tag: string;
}> = [
  {
    domains: ['arxiv.org', 'openreview.net', 'scholar.google.com', 'semanticscholar.org'],
    topic: 'research-papers',
    tag: 'research',
  },
  {
    domains: ['huggingface.co', 'openai.com', 'anthropic.com', 'deepmind.google', 'ollama.com'],
    topic: 'ai-ml',
    tag: 'ai',
  },
  {
    domains: [
      'github.com',
      'gitlab.com',
      'codeberg.org',
      'sr.ht',
      'npmjs.com',
      'crates.io',
      'docs.rs',
      'tauri.app',
    ],
    topic: 'dev-tools',
    tag: 'open-source',
  },
  {
    domains: ['figma.com', 'dribbble.com', 'behance.net', 'cosmos.so', 'mobbin.com', 'awwwards.com'],
    topic: 'design-ui',
    tag: 'design',
  },
  {
    domains: ['youtube.com', 'youtu.be', 'vimeo.com', 'loom.com', 'twitch.tv'],
    topic: 'watch-media',
    tag: 'video',
  },
  {
    domains: ['substack.com', 'medium.com', 'paulgraham.com', 'inkandswitch.com', 'stratechery.com'],
    topic: 'essays-reading',
    tag: 'essay',
  },
  {
    domains: ['ycombinator.com', 'news.ycombinator.com', 'producthunt.com', 'stripe.com'],
    topic: 'startups-product',
    tag: 'product',
  },
];

const TOPIC_KEYWORDS: Readonly<Record<SystemTopicSlug, readonly string[]>> = {
  'ai-ml': [
    'llm',
    'llms',
    'transformer',
    'embedding',
    'embeddings',
    'rag',
    'agent',
    'agents',
    'fine-tuning',
    'inference',
    'prompt',
    'gemini',
    'claude',
    'openai',
    'ollama',
    'diffusion',
  ],
  'dev-tools': [
    'rust',
    'tauri',
    'typescript',
    'react',
    'sqlite',
    'fts5',
    'postgres',
    'compiler',
    'cli',
    'sdk',
    'docker',
    'kubernetes',
    'local-first',
    'open source',
    'open-source',
    'repo',
    'wasm',
  ],
  'design-ui': [
    'typography',
    'ui',
    'ux',
    'design system',
    'figma',
    'shader',
    'shaders',
    'animation',
    'spring physics',
    'micro-interaction',
    'layout',
    'serif',
    'whitespace',
    'craft',
  ],
  'essays-reading': [
    'essay',
    'reading',
    'note-taking',
    'obsidian',
    'knowledge base',
    'pkm',
    'zettelkasten',
    'thinking',
    'philosophy',
    'writing',
    'longform',
  ],
  'startups-product': [
    'startup',
    'founder',
    'pricing',
    'distribution',
    'positioning',
    'onboarding',
    'retention',
    'pmf',
    'saas',
    'bootstrapped',
    'indie hacker',
    'monetization',
  ],
  'research-papers': [
    'paper',
    'preprint',
    'arxiv',
    'benchmark',
    'ablation',
    'theorem',
    'proof',
    'empirical',
    'dataset',
    'evaluation',
  ],
  'watch-media': [
    'talk',
    'keynote',
    'walkthrough',
    'demo',
    'podcast',
    'livestream',
    'conference',
    'watch',
  ],
  inspiration: [
    'inspiration',
    'inspo',
    'moodboard',
    'photography',
    'architecture',
    'editorial',
    'minimalism',
    'aesthetic',
    'stationery',
  ],
};

function matchesDomainList(domain: string, list: readonly string[]): boolean {
  const normalized = normalizeDomain(domain);
  return list.some((root) => normalized === root || normalized.endsWith(`.${root}`));
}

/** Normalizes a URL or host string to lowercase without a leading `www.`. */
export function normalizeDomain(domainOrUrl: string): string {
  const trimmed = domainOrUrl.trim().toLowerCase();
  if (!trimmed) return '';
  try {
    const withProtocol = trimmed.includes('://') ? trimmed : `https://${trimmed}`;
    return new URL(withProtocol).hostname.replace(/^www\./, '');
  } catch {
    const withoutProto = trimmed.replace(/^https?:\/\//, '');
    const host = (withoutProto.split('/')[0] ?? '').split(':')[0] ?? '';
    return host.replace(/^www\./, '');
  }
}

/** Deterministically detects the primary format of a bookmark using structural precedence. */
export function detectContentType(
  input: Pick<Bookmark, 'text' | 'media' | 'links' | 'quote' | 'threadTweets'>,
): ContentType {
  if (input.threadTweets.length > 0) {
    return 'thread';
  }

  const domains = input.links.map((link) => normalizeDomain(link.domain || link.expandedUrl));

  if (domains.some((d) => matchesDomainList(d, REPO_DOMAINS))) {
    return 'repo';
  }

  if (
    input.media.some((m) => m.type === 'video') ||
    domains.some((d) => matchesDomainList(d, VIDEO_DOMAINS))
  ) {
    return 'video';
  }

  if (
    domains.some((d) => matchesDomainList(d, ARTICLE_DOMAINS)) ||
    input.text.length > 600
  ) {
    return 'article';
  }

  if (input.quote !== null) {
    return 'quote';
  }

  if (input.media.some((m) => m.type === 'image' || m.type === 'gif')) {
    return 'image';
  }

  return 'tweet';
}

/** Strips raw t.co links and extracts a crisp 1-line deterministic summary. */
export function extractDeterministicSummary(text: string, maxLength = 140): string {
  const cleaned = text
    .replace(/https?:\/\/t\.co\/\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';

  const sentenceMatch = cleaned.match(/^(.+?[.!?])(?:\s|$)/);
  const firstSentence = sentenceMatch?.[1]?.trim();
  if (firstSentence && firstSentence.length <= maxLength && firstSentence.length >= 24) {
    return firstSentence;
  }

  if (cleaned.length <= maxLength) {
    return cleaned;
  }

  const slice = cleaned.slice(0, Math.max(1, maxLength - 1));
  const lastSpace = slice.lastIndexOf(' ');
  const trimmed = lastSpace > Math.floor(maxLength * 0.5) ? slice.slice(0, lastSpace) : slice;
  return `${trimmed.trimEnd()}…`;
}

/** Extracts up to 5 unique lowercase kebab-case tags from `#hashtag` tokens. */
export function extractHashtags(text: string): string[] {
  const matches = text.matchAll(/(?:^|[\s(])#([a-zA-Z0-9][a-zA-Z0-9_-]{0,48})/g);
  const unique: string[] = [];
  const seen = new Set<string>();

  for (const match of matches) {
    const raw = match[1];
    if (!raw) continue;
    const normalized = raw.toLowerCase().replace(/_/g, '-');
    if (!seen.has(normalized)) {
      seen.add(normalized);
      unique.push(normalized);
      if (unique.length >= 5) break;
    }
  }

  return unique;
}

/**
 * Classifies a bookmark with zero AI calls using domain taxonomy, structural content detection,
 * hashtag extraction, and weighted keyword heuristics.
 */
export function classifyBookmarkDeterministic(
  bookmark: Pick<Bookmark, 'text' | 'media' | 'links' | 'quote' | 'threadTweets' | 'authorHandle'>,
): DeterministicClassification {
  const contentType = detectContentType(bookmark);
  const summary = extractDeterministicSummary(bookmark.text);
  const matchedSignals: string[] = [];
  const suggestedTags = [...extractHashtags(bookmark.text)];
  const addTag = (tag: string) => {
    if (!suggestedTags.includes(tag) && suggestedTags.length < 5) {
      suggestedTags.push(tag);
    }
  };

  const domains = bookmark.links.map((link) => normalizeDomain(link.domain || link.expandedUrl));

  // 1. High-confidence domain taxonomy pass
  let topicSlug: SystemTopicSlug | null = null;
  let confidence: 'high' | 'medium' | 'low' = 'low';

  for (const domain of domains) {
    for (const rule of DOMAIN_TOPIC_MAP) {
      if (matchesDomainList(domain, rule.domains)) {
        topicSlug = rule.topic;
        confidence = 'high';
        matchedSignals.push(`domain:${domain}`);
        addTag(rule.tag);
        break;
      }
    }
    if (topicSlug) break;
  }

  // 2. Keyword heuristic pass (used when domain did not match, and to enrich signals)
  const combinedCorpus = [
    bookmark.text,
    ...bookmark.threadTweets.map((t) => t.text),
    ...bookmark.links.map((l) => `${l.title ?? ''} ${l.description ?? ''}`),
  ]
    .join(' ')
    .toLowerCase();

  if (!topicSlug) {
    let bestTopic: SystemTopicSlug | null = null;
    let bestScore = 0;
    let bestHits: string[] = [];

    for (const [slug, keywords] of Object.entries(TOPIC_KEYWORDS) as Array<
      [SystemTopicSlug, readonly string[]]
    >) {
      const hits: string[] = [];
      for (const kw of keywords) {
        const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i');
        if (re.test(combinedCorpus)) {
          hits.push(kw);
        }
      }

      if (hits.length > bestScore) {
        bestScore = hits.length;
        bestTopic = slug;
        bestHits = hits;
      }
    }

    if (bestTopic && bestScore > 0) {
      topicSlug = bestTopic;
      confidence = bestScore >= 2 ? 'medium' : 'low';
      for (const hit of bestHits) {
        matchedSignals.push(`keyword:${hit}`);
      }
    }
  }

  // 3. Structural fallback tags
  if (contentType === 'thread') addTag('thread');
  if (contentType === 'repo') addTag('github');
  if (contentType === 'video' && !topicSlug) {
    topicSlug = 'watch-media';
    confidence = 'low';
    matchedSignals.push('content_type:video');
  }

  return {
    topicSlug,
    topicId: topicSlug ? SYSTEM_TOPIC_IDS[topicSlug] : null,
    contentType,
    suggestedTags,
    summary,
    confidence,
    matchedSignals,
  };
}
