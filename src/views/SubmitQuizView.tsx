import React, { useEffect, useState } from 'react';
import { Send } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { Category, DifficultyLevel, QuizMode, UserSubmission } from '../lib/types.ts';

interface Props {
  categories: Category[];
}

export const SubmitQuizView: React.FC<Props> = ({ categories }) => {
  const [categorySlug, setCategorySlug] = useState(categories[0]?.slug || 'sci-fi');
  const [mode, setMode] = useState<QuizMode>('mcq');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('medium');
  const [prompt, setPrompt] = useState('');
  const [mediaClue, setMediaClue] = useState('');
  const [options, setOptions] = useState<[string, string, string, string]>(['', '', '', '']);
  const [correctIndex, setCorrectIndex] = useState(0);
  const [explanation, setExplanation] = useState('');
  const [mine, setMine] = useState<UserSubmission[]>([]);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const loadMine = () => {
    apiFetch<{ submissions: UserSubmission[] }>('/api/submissions/mine')
      .then((res) => setMine(res.submissions))
      .catch(() => {});
  };

  useEffect(() => {
    loadMine();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setFeedback('');
    try {
      await apiFetch('/api/submissions', {
        method: 'POST',
        body: JSON.stringify({
          category_slug: categorySlug,
          mode,
          difficulty,
          language: 'en',
          prompt,
          media_clue: mediaClue || null,
          options,
          correct_index: correctIndex,
          explanation,
        }),
      });
      setPrompt('');
      setMediaClue('');
      setOptions(['', '', '', '']);
      setExplanation('');
      setFeedback('Submitted for moderation. Approved quizzes earn +50 coins and the Director’s Cut badge.');
      loadMine();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-8 pb-8">
      <div>
        <h1 className="font-display text-3xl font-bold text-white">Submit a Quiz Question</h1>
        <p className="mt-1 text-sm text-slate-400">
          Community questions require moderator approval before entering live rounds.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5 rounded-3xl border border-white/[0.08] bg-[#0C1322] p-6 sm:p-8">
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="space-y-1.5 text-sm">
            <span className="text-slate-400">Category</span>
            <select
              value={categorySlug}
              onChange={(e) => setCategorySlug(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 text-white"
            >
              {categories.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1.5 text-sm">
            <span className="text-slate-400">Mode</span>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as QuizMode)}
              className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 text-white"
            >
              <option value="mcq">Standard MCQ</option>
              <option value="emoji">Emoji Puzzle</option>
              <option value="dialogue">Dialogue Booth</option>
              <option value="timeline">Timeline Reels</option>
            </select>
          </label>
          <label className="space-y-1.5 text-sm">
            <span className="text-slate-400">Difficulty</span>
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
              className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 text-white"
            >
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>
          </label>
        </div>

        <label className="block space-y-1.5 text-sm">
          <span className="text-slate-400">Question prompt</span>
          <textarea
            required
            minLength={6}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={2}
            placeholder="Who won Best Director for..."
            className="w-full rounded-xl border border-white/10 bg-[#060A13] p-3 text-white"
          />
        </label>

        <label className="block space-y-1.5 text-sm">
          <span className="text-slate-400">Optional clue (emoji sequence or movie quote)</span>
          <input
            value={mediaClue}
            onChange={(e) => setMediaClue(e.target.value)}
            placeholder="e.g. 🎬 🌧️ 🕵️"
            className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 text-white"
          />
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          {options.map((opt, idx) => (
            <label key={idx} className="space-y-1.5 text-sm">
              <span className="flex items-center justify-between text-slate-400">
                <span>Option {String.fromCharCode(65 + idx)}</span>
                <button
                  type="button"
                  onClick={() => setCorrectIndex(idx)}
                  className={`text-xs font-medium ${correctIndex === idx ? 'text-[#F97316]' : 'text-slate-500'}`}
                >
                  {correctIndex === idx ? 'Correct answer' : 'Mark correct'}
                </button>
              </span>
              <input
                required
                value={opt}
                onChange={(e) => {
                  const next = [...options] as [string, string, string, string];
                  next[idx] = e.target.value;
                  setOptions(next);
                }}
                className={`min-h-[44px] w-full rounded-xl border bg-[#060A13] px-3 text-white ${
                  correctIndex === idx ? 'border-[#F97316]' : 'border-white/10'
                }`}
              />
            </label>
          ))}
        </div>

        <label className="block space-y-1.5 text-sm">
          <span className="text-slate-400">Short explanation</span>
          <input
            value={explanation}
            onChange={(e) => setExplanation(e.target.value)}
            placeholder="Shown after the player answers"
            className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 text-white"
          />
        </label>

        {feedback && <p className="text-sm text-emerald-400">{feedback}</p>}
        {error && <p className="text-sm text-red-400">{error}</p>}

        <button
          disabled={saving}
          type="submit"
          className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#F97316] px-6 text-sm font-semibold text-white transition hover:bg-[#EA580C] disabled:opacity-60"
        >
          <Send className="h-4 w-4" />
          {saving ? 'Submitting...' : 'Submit for Review'}
        </button>
      </form>

      {mine.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-semibold text-white">Your submissions</h2>
          <div className="divide-y divide-white/[0.06] rounded-2xl border border-white/[0.08] bg-[#0C1322]">
            {mine.map((sub) => (
              <div key={sub.id} className="flex items-center justify-between gap-4 px-5 py-4 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-medium text-white">{sub.prompt}</p>
                  <p className="text-xs text-slate-500">
                    {sub.mode} · {sub.category_slug}
                  </p>
                </div>
                <span
                  className={`shrink-0 text-xs font-semibold uppercase ${
                    sub.status === 'approved'
                      ? 'text-emerald-400'
                      : sub.status === 'rejected'
                        ? 'text-red-400'
                        : 'text-amber-400'
                  }`}
                >
                  {sub.status}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
