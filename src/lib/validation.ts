import { z } from 'zod';
import { parseAdsterraBanner } from './adsterra.ts';

export const quizModeSchema = z.enum(['mcq', 'emoji', 'poster', 'dialogue', 'timeline']);
export const difficultySchema = z.enum(['easy', 'medium', 'hard']);

export const startQuizSchema = z.object({
  mode: quizModeSchema,
  categorySlug: z.string().max(64).nullable().optional(),
  difficulty: difficultySchema.nullable().optional(),
  limit: z.number().int().min(3).max(15).default(6),
  language: z.string().min(2).max(8).default('en'),
  isDaily: z.boolean().optional(),
});

export const answerQuizSchema = z.object({
  sessionId: z.string().min(6).max(128),
  questionId: z.string().min(2).max(128),
  selectedIndex: z.number().int().min(-1).max(3),
  responseMs: z.number().int().min(0).max(120000),
});

export const lifelineSchema = z.object({
  sessionId: z.string().min(6).max(128),
  questionId: z.string().min(2).max(128),
  type: z.enum(['fifty_fifty', 'skip', 'freeze']),
});

export const finishQuizSchema = z.object({
  sessionId: z.string().min(6).max(128),
  idempotencyKey: z.string().min(6).max(128),
});

export const questionInputSchema = z.object({
  category_slug: z.string().min(2).max(64),
  mode: quizModeSchema.default('mcq'),
  difficulty: difficultySchema.default('medium'),
  language: z.string().min(2).max(8).default('en'),
  prompt: z.string().trim().min(6).max(400),
  media_clue: z.string().trim().max(300).nullable().optional(),
  options: z.tuple([
    z.string().trim().min(1).max(140),
    z.string().trim().min(1).max(140),
    z.string().trim().min(1).max(140),
    z.string().trim().min(1).max(140),
  ]),
  correct_index: z.number().int().min(0).max(3),
  explanation: z.string().trim().max(400).default(''),
  xp_reward: z.number().int().min(5).max(200).default(25),
  coin_reward: z.number().int().min(1).max(100).default(10),
  time_limit_sec: z.number().int().min(8).max(60).default(18),
  is_published: z.boolean().default(true),
});

export const bulkImportSchema = z.object({
  label: z.string().trim().max(80).optional(),
  category_slug: z.string().trim().max(64).optional().nullable(),
  mode: quizModeSchema.optional().nullable(),
  questions: z.array(questionInputSchema).min(1).max(200),
});

export const submissionReviewSchema = z.object({
  status: z.enum(['approved', 'rejected']),
  review_note: z.string().trim().max(300).optional(),
});

export const adPageKeySchema = z.enum([
  'home',
  'play',
  'daily',
  'leaderboard',
  'tournaments',
  'social',
  'profile',
]);

export const adSlotUpdateSchema = z.object({
  zone_id: z
    .string()
    .trim()
    .max(1500)
    .refine(
      (val) => /^[a-zA-Z0-9_-]*$/.test(val) || parseAdsterraBanner(val) !== null,
      'Enter an alphanumeric Zone ID or a valid Adsterra atOptions banner script.',
    ),
  format: z.string().trim().min(2).max(32),
  is_enabled: z.boolean(),
  frequency_cap_per_hour: z.number().int().min(1).max(60),
  target_pages: z.array(adPageKeySchema).optional(),
});

export const adSettingsSchema = z.object({
  spin_direct_link_url: z
    .string()
    .trim()
    .max(500)
    .refine(
      (val) => {
        if (!val) return true;
        try {
          const u = new URL(val);
          return u.protocol === 'https:';
        } catch {
          return false;
        }
      },
      'Direct link must be empty or a valid https:// URL.',
    ),
});

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'Username must be at least 3 characters')
  .max(20, 'Username must be at most 20 characters')
  .regex(/^[a-z0-9_]+$/, 'Use only lowercase letters, numbers, and underscores');

export const announcementSchema = z.object({
  title: z.string().trim().min(3).max(100),
  body: z.string().trim().min(5).max(300),
  kind: z.enum(['winner', 'event', 'update', 'shoutout']),
  featured_username: z.string().trim().max(40).optional(),
  is_active: z.boolean().default(true),
});

export const categorySchema = z.object({
  slug: z.string().trim().min(2).max(48).regex(/^[a-z0-9-]+$/),
  name: z.string().trim().min(2).max(64),
  description: z.string().trim().min(2).max(200),
  sort_order: z.number().int().min(0).max(999).default(10),
});

export const movieSchema = z.object({
  category_slug: z.string().min(2).max(64),
  title: z.string().trim().min(1).max(120),
  release_year: z.number().int().min(1888).max(2100),
  director: z.string().trim().min(2).max(100),
  language: z.string().min(2).max(8).default('en'),
});

export const brandingSchema = z.object({
  appName: z.string().trim().min(2).max(32),
  tagline: z.string().trim().min(4).max(100),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  defaultLanguage: z.enum(['en', 'es', 'hi', 'fr']),
});

export const profileUpdateSchema = z.object({
  username: usernameSchema.optional(),
  display_name: z.string().trim().min(2).max(40),
  bio: z.string().trim().max(240),
  avatar_color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  preferred_language: z.enum(['en', 'es', 'hi', 'fr']),
});

export const adminClaimSchema = z.object({
  passcode: z.string().min(8).max(128).optional(),
});

export function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  return str.replace(/^[\s\uFEFF\xA0]+|[\s\uFEFF\xA0]+$/g, '');
}
