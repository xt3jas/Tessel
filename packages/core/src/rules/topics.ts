import { TopicSchema, type Topic } from '../schemas/organization.js';

const SYSTEM_CREATED_AT = '2026-01-01T00:00:00Z';

/** Fixed RFC 4122 UUIDs for Tessel's built-in system topics. */
export const SYSTEM_TOPIC_IDS = {
  'ai-ml': '10000000-0000-4000-8000-000000000001',
  'dev-tools': '10000000-0000-4000-8000-000000000002',
  'design-ui': '10000000-0000-4000-8000-000000000003',
  'essays-reading': '10000000-0000-4000-8000-000000000004',
  'startups-product': '10000000-0000-4000-8000-000000000005',
  'research-papers': '10000000-0000-4000-8000-000000000006',
  'watch-media': '10000000-0000-4000-8000-000000000007',
  inspiration: '10000000-0000-4000-8000-000000000008',
} as const;

export type SystemTopicSlug = keyof typeof SYSTEM_TOPIC_IDS;

interface SystemTopicSeed {
  slug: SystemTopicSlug;
  name: string;
  description: string;
  color: `#${string}`;
  icon: string;
}

const SYSTEM_TOPIC_SEEDS: readonly SystemTopicSeed[] = [
  {
    slug: 'ai-ml',
    name: 'AI & ML',
    description: 'Models, agents, prompts, evaluations, and applied machine learning.',
    color: '#8B5CF6',
    icon: 'sparkles',
  },
  {
    slug: 'dev-tools',
    name: 'Dev Tools & Engineering',
    description: 'Repositories, languages, frameworks, infrastructure, and CLI tooling.',
    color: '#3B82F6',
    icon: 'terminal',
  },
  {
    slug: 'design-ui',
    name: 'Design & Craft',
    description: 'Interfaces, typography, motion engineering, and design systems.',
    color: '#EC4899',
    icon: 'palette',
  },
  {
    slug: 'essays-reading',
    name: 'Essays & Deep Dives',
    description: 'Long-form essays, newsletters, and thoughtful technical writing.',
    color: '#F59E0B',
    icon: 'book-open',
  },
  {
    slug: 'startups-product',
    name: 'Product & Startups',
    description: 'Strategy, growth, distribution, pricing, and founder lessons.',
    color: '#10B981',
    icon: 'rocket',
  },
  {
    slug: 'research-papers',
    name: 'Research & Science',
    description: 'Academic preprints, benchmarks, systems papers, and whitepapers.',
    color: '#06B6D4',
    icon: 'flask',
  },
  {
    slug: 'watch-media',
    name: 'Videos & Talks',
    description: 'Conference talks, demos, podcasts, and video walkthroughs.',
    color: '#EF4444',
    icon: 'play-circle',
  },
  {
    slug: 'inspiration',
    name: 'Visual & Ideas',
    description: 'Visual references, photography, architecture, and creative sparks.',
    color: '#6366F1',
    icon: 'compass',
  },
];

export const SYSTEM_TOPICS: readonly Topic[] = SYSTEM_TOPIC_SEEDS.map((seed) =>
  TopicSchema.parse({
    id: SYSTEM_TOPIC_IDS[seed.slug],
    name: seed.name,
    slug: seed.slug,
    description: seed.description,
    color: seed.color,
    icon: seed.icon,
    isSystem: true,
    createdAt: SYSTEM_CREATED_AT,
    updatedAt: SYSTEM_CREATED_AT,
    deletedAt: null,
  }),
);

const SYSTEM_TOPIC_BY_SLUG: Readonly<Record<string, Topic>> = Object.fromEntries(
  SYSTEM_TOPICS.map((topic) => [topic.slug, topic]),
);

/** Resolves one of Tessel's built-in system topics by slug. */
export function getSystemTopicBySlug(slug: string): Topic | undefined {
  return SYSTEM_TOPIC_BY_SLUG[slug];
}
