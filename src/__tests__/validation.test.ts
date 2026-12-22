import { describe, expect, it } from 'vitest';
import {
  adSlotUpdateSchema,
  questionInputSchema,
  sanitizeCsvCell,
  startQuizSchema,
} from '../lib/validation.ts';

describe('CineQuiz validation schemas', () => {
  it('accepts valid MCQ question payload', () => {
    const res = questionInputSchema.safeParse({
      category_slug: 'sci-fi',
      mode: 'mcq',
      difficulty: 'medium',
      language: 'en',
      prompt: 'Who directed Blade Runner 2049?',
      options: ['Denis Villeneuve', 'Ridley Scott', 'Alex Garland', 'Rian Johnson'],
      correct_index: 0,
      explanation: 'Denis Villeneuve directed the 2017 sequel.',
    });
    expect(res.success).toBe(true);
  });

  it('rejects out-of-range correct_index', () => {
    const res = questionInputSchema.safeParse({
      category_slug: 'sci-fi',
      prompt: 'Invalid answer index test prompt',
      options: ['A', 'B', 'C', 'D'],
      correct_index: 5,
    });
    expect(res.success).toBe(false);
  });

  it('validates Adsterra zone IDs strictly', () => {
    expect(
      adSlotUpdateSchema.safeParse({
        zone_id: 'zone_12345-ab',
        format: '728x90',
        is_enabled: true,
        frequency_cap_per_hour: 6,
      }).success,
    ).toBe(true);

    expect(
      adSlotUpdateSchema.safeParse({
        zone_id: '<script>alert(1)</script>',
        format: '728x90',
        is_enabled: true,
        frequency_cap_per_hour: 6,
      }).success,
    ).toBe(false);

    expect(
      adSlotUpdateSchema.safeParse({
        zone_id: `<script>
  atOptions = {
    'key' : '40cce9ddb00dc88babcafad18408b0a1',
    'format' : 'iframe',
    'height' : 90,
    'width' : 728,
    'params' : {}
  };
</script>
<script data-cfasync="false" src="https://bancadeltempoidea.org/22/40cce9ddb00dc88babcafad18408b0a1"></script>`,
        format: '728x90',
        is_enabled: true,
        frequency_cap_per_hour: 6,
      }).success,
    ).toBe(true);
  });

  it('sanitizes CSV cells cleanly', () => {
    expect(sanitizeCsvCell('  Inception  ')).toBe('Inception');
    expect(sanitizeCsvCell('\uFEFFParasite\u00A0')).toBe('Parasite');
  });

  it('enforces valid quiz start parameters', () => {
    expect(startQuizSchema.safeParse({ mode: 'emoji', limit: 6 }).success).toBe(true);
    expect(startQuizSchema.safeParse({ mode: 'unknown_mode', limit: 6 }).success).toBe(false);
  });

  it('validates direct-link URLs and usernames strictly', async () => {
    const { adSettingsSchema, usernameSchema } = await import('../lib/validation.ts');
    expect(adSettingsSchema.safeParse({ spin_direct_link_url: 'https://example.com/offer' }).success).toBe(true);
    expect(adSettingsSchema.safeParse({ spin_direct_link_url: 'javascript:alert(1)' }).success).toBe(false);
    expect(usernameSchema.safeParse('cine_master99').success).toBe(true);
    expect(usernameSchema.safeParse('bad user!').success).toBe(false);
  });
});
