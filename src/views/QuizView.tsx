import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CheckCircle2,
  Clock,
  FastForward,
  RotateCcw,
  Share2,
  ShieldHalf,
  Snowflake,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { isSoundMuted, setSoundMuted, sfx } from '../lib/sound.ts';
import { AdSlotBanner } from '../components/AdSlotBanner.tsx';
import { StoryCardModal } from '../components/StoryCardModal.tsx';
import type {
  AdsterraSlot,
  Category,
  DifficultyLevel,
  PublicQuestion,
  QuizAnswerResult,
  QuizFinishSummary,
  QuizMode,
  QuizSessionStart,
  UserProfile,
} from '../lib/types.ts';

interface Props {
  categories: Category[];
  profile: UserProfile;
  appName: string;
  adSlots: AdsterraSlot[];
  initialMode?: QuizMode;
  initialCategory?: string | null;
  autoStartDaily?: boolean;
  onProfileUpdate: (updates: Partial<UserProfile>) => void;
  onClearDaily?: () => void;
}

type Stage = 'SETUP' | 'PLAYING' | 'SUMMARY';

const MODES: Array<{ id: QuizMode; label: string; subtitle: string }> = [
  { id: 'mcq', label: 'Standard MCQ', subtitle: 'Classic 4-option cinema trivia' },
  { id: 'emoji', label: 'Emoji Puzzle', subtitle: 'Decode films from emoji clues' },
  { id: 'poster', label: 'Poster Mystery', subtitle: 'Spot movies from visual stills' },
  { id: 'dialogue', label: 'Dialogue Booth', subtitle: 'Identify famous quotes' },
  { id: 'timeline', label: 'Timeline Reels', subtitle: 'Release order challenges' },
];

export const QuizView: React.FC<Props> = ({
  categories,
  profile,
  appName,
  adSlots,
  initialMode = 'mcq',
  initialCategory = null,
  autoStartDaily = false,
  onProfileUpdate,
  onClearDaily,
}) => {
  const [stage, setStage] = useState<Stage>('SETUP');
  const [mode, setMode] = useState<QuizMode>(initialMode);
  const [categorySlug, setCategorySlug] = useState<string>(initialCategory || '');
  const [difficulty, setDifficulty] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [muted, setMuted] = useState(isSoundMuted());

  const [sessionId, setSessionId] = useState('');
  const [questions, setQuestions] = useState<PublicQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [timeLeft, setTimeLeft] = useState(18);
  const [frozen, setFrozen] = useState(false);
  const [removedOptions, setRemovedOptions] = useState<number[]>([]);
  const [answerResult, setAnswerResult] = useState<QuizAnswerResult | null>(null);
  const [runningScore, setRunningScore] = useState(0);
  const [summary, setSummary] = useState<QuizFinishSummary | null>(null);
  const [showStoryCard, setShowStoryCard] = useState(false);
  const questionStartRef = useRef<number>(Date.now());
  const dailyStartedRef = useRef(false);

  const postQuizAd = adSlots.find((s) => s.placement === 'post_quiz');
  const activeQuestion = questions[currentIndex];

  const startQuiz = useCallback(
    async (selectedMode: QuizMode, cat?: string | null, isDaily = false) => {
      setLoading(true);
      setError('');
      try {
        const res = await apiFetch<QuizSessionStart>('/api/quiz/start', {
          method: 'POST',
          body: JSON.stringify({
            mode: selectedMode,
            categorySlug: cat || null,
            difficulty: (difficulty || null) as DifficultyLevel | null,
            limit: isDaily ? 5 : 6,
            isDaily,
          }),
        });
        setSessionId(res.sessionId);
        setQuestions(res.questions);
        setCurrentIndex(0);
        setRunningScore(0);
        setAnswerResult(null);
        setRemovedOptions([]);
        setFrozen(false);
        setSummary(null);
        setTimeLeft(res.questions[0]?.time_limit_sec || 18);
        questionStartRef.current = Date.now();
        setStage('PLAYING');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to start quiz.');
      } finally {
        setLoading(false);
      }
    },
    [difficulty],
  );

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (initialCategory !== null) setCategorySlug(initialCategory);
  }, [initialCategory]);

  useEffect(() => {
    if (autoStartDaily && !dailyStartedRef.current) {
      dailyStartedRef.current = true;
      startQuiz('mcq', null, true);
      onClearDaily?.();
    }
  }, [autoStartDaily, startQuiz, onClearDaily]);

  const submitAnswer = useCallback(
    async (selectedIndex: number) => {
      if (!activeQuestion || answerResult || !sessionId) return;
      const responseMs = Math.max(0, Date.now() - questionStartRef.current);
      try {
        const res = await apiFetch<QuizAnswerResult>('/api/quiz/answer', {
          method: 'POST',
          body: JSON.stringify({
            sessionId,
            questionId: activeQuestion.id,
            selectedIndex,
            responseMs,
          }),
        });
        setAnswerResult(res);
        setRunningScore((s) => s + res.pointsAwarded);
        if (res.isCorrect) sfx.correct();
        else sfx.wrong();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not verify answer.');
      }
    },
    [activeQuestion, answerResult, sessionId],
  );

  // Countdown timer
  useEffect(() => {
    if (stage !== 'PLAYING' || !activeQuestion || answerResult || frozen) return;
    const id = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          submitAnswer(-1);
          return 0;
        }
        if (prev <= 5) sfx.tick();
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [stage, activeQuestion, answerResult, frozen, submitAnswer]);

  const handleLifeline = async (type: 'fifty_fifty' | 'skip' | 'freeze') => {
    if (!activeQuestion || answerResult || !sessionId) return;
    setError('');
    try {
      const res = await apiFetch<{
        coinsSpent: number;
        remainingCoins: number;
        removedIndices: number[];
        extraSeconds: number;
      }>('/api/quiz/lifeline', {
        method: 'POST',
        body: JSON.stringify({ sessionId, questionId: activeQuestion.id, type }),
      });
      onProfileUpdate({ coins: res.remainingCoins });
      sfx.click();
      if (type === 'fifty_fifty') setRemovedOptions(res.removedIndices);
      if (type === 'freeze') {
        setFrozen(true);
        setTimeLeft((t) => t + res.extraSeconds);
      }
      if (type === 'skip') {
        await submitAnswer(-1);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lifeline unavailable.');
    }
  };

  const handleNext = async () => {
    if (currentIndex < questions.length - 1) {
      const next = currentIndex + 1;
      setCurrentIndex(next);
      setAnswerResult(null);
      setRemovedOptions([]);
      setFrozen(false);
      setTimeLeft(questions[next].time_limit_sec);
      questionStartRef.current = Date.now();
    } else {
      setLoading(true);
      try {
        const res = await apiFetch<QuizFinishSummary>('/api/quiz/finish', {
          method: 'POST',
          body: JSON.stringify({ sessionId, idempotencyKey: `fin_${sessionId}` }),
        });
        setSummary(res);
        onProfileUpdate({
          xp: res.newXp,
          coins: res.newCoins,
          level: res.newLevel,
          streak_days: res.streakDays,
          quizzes_completed: profile.quizzes_completed + 1,
          badges: Array.from(new Set([...profile.badges, ...res.newlyUnlockedBadges])),
        });
        sfx.victory();
        setStage('SUMMARY');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not finalize quiz.');
      } finally {
        setLoading(false);
      }
    }
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    setSoundMuted(next);
  };

  if (stage === 'SETUP') {
    return (
      <div className="mx-auto max-w-4xl space-y-8 pb-8">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">Choose your mode</h1>
          <p className="mt-2 text-sm text-slate-400">
            Configure mode, genre, and difficulty. Correct answers are verified strictly on the server.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {MODES.map((m) => (
            <button
              key={m.id}
              onClick={() => setMode(m.id)}
              className={`rounded-2xl border p-5 text-left transition ${
                mode === m.id
                  ? 'border-[#F97316] bg-[#F97316]/10'
                  : 'border-white/[0.08] bg-[#0C1322] hover:border-white/20'
              }`}
            >
              <p className="font-display text-base font-semibold text-white">{m.label}</p>
              <p className="mt-1 text-xs text-slate-400">{m.subtitle}</p>
            </button>
          ))}
        </div>

        <div className="grid gap-4 rounded-2xl border border-white/[0.08] bg-[#0C1322] p-6 sm:grid-cols-2">
          <label className="space-y-2 text-sm">
            <span className="font-medium text-slate-300">Category</span>
            <select
              value={categorySlug}
              onChange={(e) => setCategorySlug(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 text-sm text-white"
            >
              <option value="">All Genres</option>
              {categories.map((cat) => (
                <option key={cat.slug} value={cat.slug}>
                  {cat.name}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-2 text-sm">
            <span className="font-medium text-slate-300">Difficulty</span>
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 text-sm text-white"
            >
              <option value="">Mixed</option>
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>
          </label>
        </div>

        {error && (
          <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
            {error}
          </p>
        )}

        <button
          disabled={loading}
          onClick={() => startQuiz(mode, categorySlug || null, false)}
          className="inline-flex min-h-[52px] w-full items-center justify-center rounded-xl bg-[#F97316] px-8 text-sm font-semibold text-white transition hover:bg-[#EA580C] disabled:opacity-60 sm:w-auto"
        >
          {loading ? 'Preparing round...' : `Start ${MODES.find((m) => m.id === mode)?.label}`}
        </button>
      </div>
    );
  }

  if (stage === 'SUMMARY' && summary) {
    return (
      <div className="mx-auto max-w-2xl space-y-6 pb-8">
        <div className="rounded-3xl border border-white/[0.08] bg-[#0C1322] p-8 text-center">
          <p className="text-xs font-medium text-[#F97316]">Round complete · {summary.mode.toUpperCase()}</p>
          <h1 className="mt-2 font-display text-5xl font-bold text-white tabular-nums">{summary.score}</h1>
          <p className="mt-1 text-sm text-slate-400">total points scored</p>

          <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div className="rounded-2xl bg-[#060A13] p-4">
              <p className="text-xs text-slate-400">Accuracy</p>
              <p className="mt-1 font-mono text-xl font-semibold text-white tabular-nums">{summary.accuracy}%</p>
            </div>
            <div className="rounded-2xl bg-[#060A13] p-4">
              <p className="text-xs text-slate-400">Correct</p>
              <p className="mt-1 font-mono text-xl font-semibold text-white tabular-nums">
                {summary.correctCount}/{summary.totalQuestions}
              </p>
            </div>
            <div className="rounded-2xl bg-[#060A13] p-4">
              <p className="text-xs text-slate-400">XP Earned</p>
              <p className="mt-1 font-mono text-xl font-semibold text-[#F97316] tabular-nums">+{summary.xpEarned}</p>
            </div>
            <div className="rounded-2xl bg-[#060A13] p-4">
              <p className="text-xs text-slate-400">Coins</p>
              <p className="mt-1 font-mono text-xl font-semibold text-white tabular-nums">+{summary.coinsEarned}</p>
            </div>
          </div>

          {summary.newlyUnlockedBadges.length > 0 && (
            <div className="mt-6 rounded-xl border border-[#F97316]/30 bg-[#F97316]/10 px-4 py-3 text-sm text-orange-200">
              Badge unlocked: <strong>{summary.newlyUnlockedBadges.join(', ')}</strong>
            </div>
          )}

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={() => setStage('SETUP')}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#F97316] px-6 text-sm font-semibold text-white transition hover:bg-[#EA580C]"
            >
              <RotateCcw className="h-4 w-4" />
              Play Again
            </button>
            <button
              onClick={() => setShowStoryCard(true)}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-6 text-sm font-semibold text-white transition hover:bg-white/[0.08]"
            >
              <Share2 className="h-4 w-4 text-[#F97316]" />
              Share Story Card
            </button>
          </div>
        </div>

        <AdSlotBanner slot={postQuizAd} page="play" />

        <StoryCardModal
          open={showStoryCard}
          onClose={() => setShowStoryCard(false)}
          summary={summary}
          displayName={profile.display_name}
          appName={appName}
        />
      </div>
    );
  }

  if (!activeQuestion) return null;

  const progress = ((currentIndex + (answerResult ? 1 : 0)) / questions.length) * 100;
  const isImageClue = Boolean(activeQuestion.media_clue && activeQuestion.media_clue.startsWith('/'));

  return (
    <div className="mx-auto max-w-3xl space-y-6 pb-8">
      {/* Top HUD */}
      <div className="flex items-center justify-between gap-4">
        <div className="text-sm text-slate-400 tabular-nums">
          Question <span className="font-semibold text-white">{currentIndex + 1}</span> / {questions.length} ·{' '}
          <span className="font-mono text-white">{runningScore}</span> pts
        </div>
        <div className="flex items-center gap-3">
          <div
            className={`flex items-center gap-1.5 font-mono text-sm font-semibold tabular-nums ${
              timeLeft <= 5 && !frozen ? 'text-red-400' : 'text-white'
            }`}
          >
            <Clock className="h-4 w-4 text-[#F97316]" />
            {frozen ? `${timeLeft}s · Frozen` : `${timeLeft}s`}
          </div>
          <button
            onClick={toggleMute}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-[#0C1322] text-slate-300 hover:text-white"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
        <div
          className="h-full rounded-full bg-[#F97316] transition-all duration-300"
          style={{ width: `${progress}%` }}
        />
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={activeQuestion.id}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.2 }}
          className="space-y-6 rounded-3xl border border-white/[0.08] bg-[#0C1322] p-6 sm:p-8"
        >
          <p className="text-xs font-medium text-slate-400">
            {activeQuestion.mode.toUpperCase()} · {activeQuestion.difficulty} · +{activeQuestion.xp_reward} XP
          </p>

          {isImageClue && activeQuestion.media_clue && (
            <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#060A13]">
              <img
                src={activeQuestion.media_clue}
                alt="Visual movie clue"
                referrerPolicy="no-referrer"
                className="h-56 w-full object-cover sm:h-64"
              />
            </div>
          )}

          {!isImageClue && activeQuestion.media_clue && (
            <div className="rounded-2xl border border-white/[0.08] bg-[#060A13] px-6 py-7 text-center">
              <p
                className={
                  activeQuestion.mode === 'emoji'
                    ? 'text-4xl tracking-[0.22em] sm:text-5xl'
                    : 'font-display text-xl font-medium italic text-white sm:text-2xl'
                }
              >
                {activeQuestion.media_clue}
              </p>
            </div>
          )}

          <h2 className="font-display text-xl font-semibold leading-snug text-white sm:text-2xl">
            {activeQuestion.prompt}
          </h2>

          {/* Options */}
          <div className="grid gap-3 sm:grid-cols-2">
            {activeQuestion.options.map((opt, idx) => {
              const isRemoved = removedOptions.includes(idx);
              const isSelected = answerResult?.selectedIndex === idx;
              const isCorrect = answerResult?.correctIndex === idx;
              let style =
                'border-white/10 bg-[#060A13] text-slate-200 hover:border-[#F97316]/60 hover:bg-[#111B2E]';
              if (answerResult) {
                if (isCorrect) style = 'border-emerald-500/70 bg-emerald-500/15 text-emerald-100';
                else if (isSelected) style = 'border-red-500/70 bg-red-500/15 text-red-100';
                else style = 'border-white/[0.05] bg-[#060A13] text-slate-500';
              } else if (isRemoved) {
                style = 'border-white/[0.04] bg-[#060A13]/40 text-slate-600 line-through opacity-50';
              }

              return (
                <button
                  key={idx}
                  disabled={Boolean(answerResult) || isRemoved}
                  onClick={() => submitAnswer(idx)}
                  className={`flex min-h-[56px] items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left text-sm font-medium transition ${style}`}
                >
                  <span className="flex items-center gap-3">
                    <span className="font-mono text-xs text-slate-500">{String.fromCharCode(65 + idx)}</span>
                    <span>{opt}</span>
                  </span>
                  {answerResult && isCorrect && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />}
                  {answerResult && isSelected && !isCorrect && <XCircle className="h-4 w-4 shrink-0 text-red-400" />}
                </button>
              );
            })}
          </div>

          {/* Lifelines */}
          {!answerResult && (
            <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-4">
              <button
                onClick={() => handleLifeline('fifty_fifty')}
                className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/10 bg-white/[0.03] px-3.5 text-xs font-medium text-slate-300 transition hover:bg-white/[0.08]"
              >
                <ShieldHalf className="h-3.5 w-3.5 text-[#F97316]" />
                50/50 · 20 coins
              </button>
              <button
                onClick={() => handleLifeline('freeze')}
                className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/10 bg-white/[0.03] px-3.5 text-xs font-medium text-slate-300 transition hover:bg-white/[0.08]"
              >
                <Snowflake className="h-3.5 w-3.5 text-sky-400" />
                Freeze +10s · 15 coins
              </button>
              <button
                onClick={() => handleLifeline('skip')}
                className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/10 bg-white/[0.03] px-3.5 text-xs font-medium text-slate-300 transition hover:bg-white/[0.08]"
              >
                <FastForward className="h-3.5 w-3.5 text-amber-400" />
                Skip · 25 coins
              </button>
              <span className="ml-auto font-mono text-xs text-slate-500 tabular-nums">
                Balance: {profile.coins} coins
              </span>
            </div>
          )}

          {error && <p className="text-xs text-red-400">{error}</p>}

          {/* Answer Feedback & Next */}
          {answerResult && (
            <div className="flex flex-col gap-4 border-t border-white/[0.08] pt-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <p className={`text-sm font-semibold ${answerResult.isCorrect ? 'text-emerald-400' : 'text-red-400'}`}>
                  {answerResult.isCorrect
                    ? `Correct · +${answerResult.pointsAwarded} pts · +${answerResult.xpAwarded} XP`
                    : 'Not quite'}
                </p>
                <p className="text-sm text-slate-300">{answerResult.explanation}</p>
              </div>
              <button
                disabled={loading}
                onClick={handleNext}
                className="min-h-[46px] shrink-0 whitespace-nowrap rounded-xl bg-[#F97316] px-6 text-sm font-semibold text-white transition hover:bg-[#EA580C]"
              >
                {currentIndex < questions.length - 1 ? 'Next Question' : 'View Results'}
              </button>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
};
