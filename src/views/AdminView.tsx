import React, { useCallback, useEffect, useState } from 'react';
import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Check, Copy, Download, RotateCcw, ShieldAlert, Star, Trash2, Upload } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { questionInputSchema, sanitizeCsvCell } from '../lib/validation.ts';
import { parseAdsterraBanner } from '../lib/adsterra.ts';
import type {
  AdPageKey,
  AdSettings,
  AdminQuestion,
  AdminUserRow,
  AdsterraSlot,
  Announcement,
  AppBranding,
  AuditLog,
  Category,
  HealthStatus,
  ImportBatch,
  Movie,
  QuizMode,
  UserProfile,
  UserSubmission,
} from '../lib/types.ts';

interface Props {
  profile: UserProfile;
  health: HealthStatus | null;
  isAdmin?: boolean;
  onGoProfile: () => void;
  onDataChanged: () => void;
}

type AdminTab = 'overview' | 'content' | 'users' | 'moderation' | 'import' | 'ads' | 'announcements' | 'database';

const AD_PAGE_OPTIONS: Array<{ key: AdPageKey; label: string }> = [
  { key: 'home', label: 'Home' },
  { key: 'play', label: 'Quiz' },
  { key: 'daily', label: 'Daily & Spin' },
  { key: 'leaderboard', label: 'Top 20' },
  { key: 'tournaments', label: 'Tournaments' },
  { key: 'social', label: 'Social' },
  { key: 'profile', label: 'Profile' },
];

interface OverviewResponse {
  stats: {
    totalQuestions: number;
    publishedQuestions: number;
    totalCategories: number;
    totalSessions: number;
    completedSessions: number;
    pendingSubmissions: number;
    activePlayers: number;
    enabledAdSlots: number;
  };
  byMode: Array<{ mode: string; questions: number; sessions: number }>;
  byCategory: Array<{ name: string; questions: number }>;
  categories: Category[];
  movies: Movie[];
  questions: AdminQuestion[];
  submissions: UserSubmission[];
  adSlots: AdsterraSlot[];
  adSettings?: AdSettings;
  importBatches?: ImportBatch[];
  announcements: Announcement[];
  auditLogs: AuditLog[];
  branding: AppBranding;
}

interface ParsedImportRow {
  rowNum: number;
  valid: boolean;
  error?: string;
  data?: ReturnType<typeof questionInputSchema.parse>;
  rawPrompt: string;
}

export const AdminView: React.FC<Props> = ({ profile, health, isAdmin = false, onGoProfile, onDataChanged }) => {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [migrations, setMigrations] = useState<Array<{ name: string; sql: string }>>([]);
  const [copiedSql, setCopiedSql] = useState<string | null>(null);

  // Content quick forms
  const [newCatSlug, setNewCatSlug] = useState('');
  const [newCatName, setNewCatName] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');
  const [newMovieTitle, setNewMovieTitle] = useState('');
  const [newMovieYear, setNewMovieYear] = useState('2024');
  const [newMovieDir, setNewMovieDir] = useState('');

  // Bulk importer state
  const [importRows, setImportRows] = useState<ParsedImportRow[]>([]);
  const [importing, setImporting] = useState(false);
  const [importCategoryOverride, setImportCategoryOverride] = useState('');
  const [importModeOverride, setImportModeOverride] = useState('');
  const [importBatchLabel, setImportBatchLabel] = useState('');
  const [confirmRollbackId, setConfirmRollbackId] = useState<string | null>(null);

  // Spin Direct-Link ad state
  const [spinDirectLink, setSpinDirectLink] = useState('');

  // Admin-only Users Directory state
  const [adminUsers, setAdminUsers] = useState<AdminUserRow[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [usersError, setUsersError] = useState('');

  // Announcement form
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annKind, setAnnKind] = useState<'winner' | 'event' | 'update' | 'shoutout'>('winner');
  const [annUser, setAnnUser] = useState('');

  // Branding form
  const [brandName, setBrandName] = useState('');
  const [brandTagline, setBrandTagline] = useState('');

  const loadOverview = useCallback(async () => {
    setError('');
    try {
      const res = await apiFetch<OverviewResponse>('/api/admin/overview');
      setData(res);
      setBrandName(res.branding.appName);
      setBrandTagline(res.branding.tagline);
      setSpinDirectLink(res.adSettings?.spin_direct_link_url || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin console.');
    }
  }, []);

  const loadAdminUsers = useCallback(async () => {
    setUsersError('');
    try {
      const res = await apiFetch<{ users: AdminUserRow[] }>('/api/admin/users');
      setAdminUsers(res.users || []);
    } catch (err) {
      setUsersError(err instanceof Error ? err.message : 'Unable to load users directory.');
    }
  }, []);

  const isOwnerAdmin =
    isAdmin ||
    (profile.role === 'admin' &&
      (profile.email || '').trim().toLowerCase() === 'sahil.hussain.div@gmail.com');

  useEffect(() => {
    if (isOwnerAdmin) {
      loadOverview();
      loadAdminUsers();
      apiFetch<{ files: Array<{ name: string; sql: string }> }>('/api/admin/migrations')
        .then((res) => setMigrations(res.files))
        .catch(() => {});
    }
  }, [isOwnerAdmin, loadOverview, loadAdminUsers]);

  if (!isOwnerAdmin) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-white/[0.08] bg-[#0C1322] p-10 text-center">
        <ShieldAlert className="mx-auto h-10 w-10 text-[#F97316]" />
        <h1 className="mt-4 font-display text-2xl font-bold text-white">Admin Access Restricted</h1>
        <p className="mt-2 text-sm text-slate-400">
          This console is restricted exclusively to the designated CineQuiz owner account.
        </p>
        <button
          onClick={onGoProfile}
          className="mt-6 min-h-[46px] rounded-xl bg-[#F97316] px-6 text-sm font-semibold text-white hover:bg-[#EA580C]"
        >
          Go to Profile &amp; Sign In
        </button>
      </div>
    );
  }

  const normalizeImportRecords = (records: Array<Record<string, unknown>>) => {
    const parsedRows: ParsedImportRow[] = records.map((rec, i) => {
      const options: [string, string, string, string] = [
        sanitizeCsvCell(rec.option_a ?? rec.optionA ?? rec.a ?? ''),
        sanitizeCsvCell(rec.option_b ?? rec.optionB ?? rec.b ?? ''),
        sanitizeCsvCell(rec.option_c ?? rec.optionC ?? rec.c ?? ''),
        sanitizeCsvCell(rec.option_d ?? rec.optionD ?? rec.d ?? ''),
      ];
      const rawPrompt = sanitizeCsvCell(rec.prompt ?? rec.question ?? '');
      const rawCorrect = rec.correct_index ?? rec.correctIndex ?? rec.answer ?? 0;
      const fallbackCat = importCategoryOverride || sanitizeCsvCell(rec.category_slug ?? rec.category ?? 'sci-fi').toLowerCase();
      const effectiveMode = (importModeOverride || sanitizeCsvCell(rec.mode ?? 'mcq').toLowerCase() || 'mcq') as QuizMode;
      const candidate = {
        category_slug: importCategoryOverride || fallbackCat || 'sci-fi',
        mode: effectiveMode,
        difficulty: (sanitizeCsvCell(rec.difficulty ?? 'medium').toLowerCase() || 'medium') as
          | 'easy'
          | 'medium'
          | 'hard',
        language: sanitizeCsvCell(rec.language ?? 'en').toLowerCase() || 'en',
        prompt: rawPrompt,
        media_clue: sanitizeCsvCell(rec.media_clue ?? '') || null,
        options,
        correct_index: Number(rawCorrect),
        explanation: sanitizeCsvCell(rec.explanation ?? ''),
        xp_reward: Number(rec.xp_reward ?? 25) || 25,
        coin_reward: Number(rec.coin_reward ?? 10) || 10,
        time_limit_sec: Number(rec.time_limit_sec ?? 18) || 18,
        is_published: true,
      };

      const check = questionInputSchema.safeParse(candidate);
      if (!check.success) {
        return {
          rowNum: i + 1,
          valid: false,
          error: check.error.issues[0]?.message || 'Validation failed',
          rawPrompt: rawPrompt || '(empty)',
        };
      }
      return { rowNum: i + 1, valid: true, data: check.data, rawPrompt };
    });
    setImportRows(parsedRows);
  };

  const handleFileUpload = async (file: File) => {
    setError('');
    setNotice('');
    const name = file.name.toLowerCase();
    try {
      if (name.endsWith('.json')) {
        const text = await file.text();
        const json = JSON.parse(text);
        const list = Array.isArray(json) ? json : json.questions;
        if (!Array.isArray(list)) throw new Error('JSON must be an array of question objects.');
        normalizeImportRecords(list);
      } else if (name.endsWith('.csv')) {
        Papa.parse<Record<string, unknown>>(file, {
          header: true,
          skipEmptyLines: true,
          complete: (results) => normalizeImportRecords(results.data),
          error: (err) => setError(err.message),
        });
      } else if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array' });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
        normalizeImportRecords(rows);
      } else {
        setError('Unsupported file format. Please upload CSV, JSON, or Excel (.xlsx/.xls).');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse file.');
    }
  };

  const handleCommitImport = async () => {
    const validPayload = importRows.filter((r) => r.valid && r.data).map((r) => ({
      ...r.data!,
      category_slug: importCategoryOverride || r.data!.category_slug,
      mode: (importModeOverride || r.data!.mode) as QuizMode,
    }));
    if (validPayload.length === 0) return;
    setImporting(true);
    setError('');
    try {
      const res = await apiFetch<{ imported: number; skippedDuplicates: number; batchId?: string }>('/api/admin/questions/bulk', {
        method: 'POST',
        body: JSON.stringify({
          label: importBatchLabel.trim() || undefined,
          category_slug: importCategoryOverride || null,
          mode: importModeOverride || null,
          questions: validPayload,
        }),
      });
      setNotice(`Imported ${res.imported} questions (${res.skippedDuplicates} duplicates skipped).`);
      setImportRows([]);
      setImportBatchLabel('');
      loadOverview();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk import failed.');
    } finally {
      setImporting(false);
    }
  };

  const handleRollbackBatch = async (batchId: string) => {
    setError('');
    try {
      const res = await apiFetch<{ deletedQuestions: number }>(`/api/admin/import-batches/${batchId}`, {
        method: 'DELETE',
      });
      setConfirmRollbackId(null);
      setNotice(`Rolled back batch (${res.deletedQuestions} questions deleted).`);
      loadOverview();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to rollback batch.');
    }
  };

  const handleFeatureCategory = async (categoryId: string, name: string) => {
    setError('');
    try {
      await apiFetch(`/api/admin/categories/${categoryId}/feature`, { method: 'POST' });
      setNotice(`Pinned "${name}" to the top of the Home page.`);
      loadOverview();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update featured category.');
    }
  };

  const handleSaveSpinDirectLink = async () => {
    setError('');
    try {
      await apiFetch('/api/admin/ad-settings', {
        method: 'PATCH',
        body: JSON.stringify({ spin_direct_link_url: spinDirectLink.trim() }),
      });
      setNotice('Saved Spin Direct-Link ad URL.');
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid direct link URL (must start with https://).');
    }
  };

  const downloadCsvTemplate = () => {
    const csv =
      'category_slug,mode,difficulty,language,prompt,media_clue,option_a,option_b,option_c,option_d,correct_index,explanation,xp_reward,coin_reward,time_limit_sec\n' +
      'sci-fi,mcq,medium,en,"Which director helmed Arrival (2016)?","",Denis Villeneuve,Ridley Scott,Christopher Nolan,Alex Garland,0,"Denis Villeneuve directed Arrival (2016).",25,12,18\n';
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'cinequiz-import-template.csv';
    a.click();
  };

  const handleReviewSubmission = async (id: string, status: 'approved' | 'rejected') => {
    try {
      await apiFetch(`/api/admin/submissions/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setNotice(`Submission ${status}.`);
      loadOverview();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to review submission.');
    }
  };

  const handleUpdateAdSlot = async (slot: AdsterraSlot) => {
    try {
      await apiFetch(`/api/admin/ad-slots/${slot.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          zone_id: slot.zone_id,
          format: slot.format,
          is_enabled: slot.is_enabled,
          frequency_cap_per_hour: slot.frequency_cap_per_hour,
          target_pages: slot.target_pages ?? ['home', 'play', 'leaderboard'],
        }),
      });
      setNotice(`Updated Adsterra slot: ${slot.name}`);
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save ad slot.');
    }
  };

  const handleCreateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/announcements', {
        method: 'POST',
        body: JSON.stringify({
          title: annTitle,
          body: annBody,
          kind: annKind,
          featured_username: annUser || undefined,
          is_active: true,
        }),
      });
      setAnnTitle('');
      setAnnBody('');
      setAnnUser('');
      setNotice('Announcement published.');
      loadOverview();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish announcement.');
    }
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/branding', {
        method: 'PATCH',
        body: JSON.stringify({
          appName: brandName,
          tagline: brandTagline,
          accentColor: '#F97316',
          defaultLanguage: 'en',
        }),
      });
      setNotice('Branding updated.');
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update branding.');
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/categories', {
        method: 'POST',
        body: JSON.stringify({ slug: newCatSlug, name: newCatName, description: newCatDesc }),
      });
      setNewCatSlug('');
      setNewCatName('');
      setNewCatDesc('');
      setNotice('Category added.');
      loadOverview();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add category.');
    }
  };

  const handleAddMovie = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/movies', {
        method: 'POST',
        body: JSON.stringify({
          category_slug: data?.categories[0]?.slug || 'sci-fi',
          title: newMovieTitle,
          release_year: Number(newMovieYear),
          director: newMovieDir,
        }),
      });
      setNewMovieTitle('');
      setNewMovieDir('');
      setNotice('Movie added to catalog.');
      loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add movie.');
    }
  };

  const handleDeleteQuestion = async (id: string) => {
    try {
      await apiFetch(`/api/admin/questions/${id}`, { method: 'DELETE' });
      loadOverview();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete question.');
    }
  };

  const tabs: Array<{ id: AdminTab; label: string }> = [
    { id: 'overview', label: 'Analytics' },
    { id: 'content', label: 'Catalog' },
    { id: 'users', label: `Users (${adminUsers.length})` },
    { id: 'moderation', label: `Moderation (${data?.stats.pendingSubmissions ?? 0})` },
    { id: 'import', label: 'Bulk Import' },
    { id: 'ads', label: 'Adsterra' },
    { id: 'announcements', label: 'Shoutouts' },
    { id: 'database', label: 'Database & Logs' },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-8">
      <div>
        <h1 className="font-display text-3xl font-bold text-white">Admin Console</h1>
        <p className="mt-1 text-sm text-slate-400">
          Role-verified management for questions, moderation, bulk imports, Adsterra slots, and Supabase migrations.
        </p>
      </div>

      {/* Tabs */}
      <div className="flex gap-1.5 overflow-x-auto rounded-2xl border border-white/[0.08] bg-[#0C1322] p-1.5">
        {tabs.map((item) => (
          <button
            key={item.id}
            onClick={() => setTab(item.id)}
            className={`min-h-[38px] shrink-0 whitespace-nowrap rounded-xl px-4 text-xs font-medium transition ${
              tab === item.id ? 'bg-[#F97316] text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {notice && (
        <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">
          {notice}
        </p>
      )}
      {error && (
        <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>
      )}

      {/* Overview & Analytics */}
      {tab === 'overview' && data && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-2xl border border-white/[0.08] bg-[#0C1322] p-5">
              <p className="text-xs text-slate-400">Published Questions</p>
              <p className="mt-2 font-mono text-2xl font-semibold text-white tabular-nums">
                {data.stats.publishedQuestions}
              </p>
            </div>
            <div className="rounded-2xl border border-white/[0.08] bg-[#0C1322] p-5">
              <p className="text-xs text-slate-400">Quiz Sessions</p>
              <p className="mt-2 font-mono text-2xl font-semibold text-white tabular-nums">
                {data.stats.totalSessions}
              </p>
            </div>
            <div className="rounded-2xl border border-white/[0.08] bg-[#0C1322] p-5">
              <p className="text-xs text-slate-400">Pending Reviews</p>
              <p className="mt-2 font-mono text-2xl font-semibold text-[#F97316] tabular-nums">
                {data.stats.pendingSubmissions}
              </p>
            </div>
            <div className="rounded-2xl border border-white/[0.08] bg-[#0C1322] p-5">
              <p className="text-xs text-slate-400">Active Ad Slots</p>
              <p className="mt-2 font-mono text-2xl font-semibold text-white tabular-nums">
                {data.stats.enabledAdSlots}
              </p>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-white/[0.08] bg-[#0C1322] p-6">
              <h2 className="font-display text-base font-semibold text-white">Questions by mode</h2>
              <div className="mt-4 h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.byMode}>
                    <XAxis dataKey="mode" stroke="#64748B" fontSize={12} />
                    <YAxis stroke="#64748B" fontSize={12} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#060A13', borderColor: 'rgba(255,255,255,0.1)', borderRadius: 12 }}
                    />
                    <Bar dataKey="questions" fill="#F97316" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-2xl border border-white/[0.08] bg-[#0C1322] p-6">
              <h2 className="font-display text-base font-semibold text-white">Questions by category</h2>
              <div className="mt-4 h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.byCategory}>
                    <XAxis dataKey="name" stroke="#64748B" fontSize={11} />
                    <YAxis stroke="#64748B" fontSize={12} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#060A13', borderColor: 'rgba(255,255,255,0.1)', borderRadius: 12 }}
                    />
                    <Bar dataKey="questions" fill="#38BDF8" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Catalog Manager */}
      {tab === 'content' && data && (
        <div className="space-y-6">
          <div className="grid gap-6 md:grid-cols-2">
            <form onSubmit={handleAddCategory} className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#0C1322] p-6">
              <h2 className="font-display text-base font-semibold text-white">Add Category</h2>
              <input
                required
                placeholder="slug (e.g. horror)"
                value={newCatSlug}
                onChange={(e) => setNewCatSlug(e.target.value)}
                className="min-h-[42px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 text-sm text-white"
              />
              <input
                required
                placeholder="Display Name"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                className="min-h-[42px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 text-sm text-white"
              />
              <input
                required
                placeholder="Short description"
                value={newCatDesc}
                onChange={(e) => setNewCatDesc(e.target.value)}
                className="min-h-[42px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 text-sm text-white"
              />
              <button className="min-h-[42px] rounded-xl bg-[#F97316] px-5 text-xs font-semibold text-white hover:bg-[#EA580C]">
                Create Category
              </button>
            </form>

            <form onSubmit={handleAddMovie} className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#0C1322] p-6">
              <h2 className="font-display text-base font-semibold text-white">Add Movie Entry</h2>
              <input
                required
                placeholder="Movie title"
                value={newMovieTitle}
                onChange={(e) => setNewMovieTitle(e.target.value)}
                className="min-h-[42px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 text-sm text-white"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  required
                  type="number"
                  placeholder="Year"
                  value={newMovieYear}
                  onChange={(e) => setNewMovieYear(e.target.value)}
                  className="min-h-[42px] rounded-xl border border-white/10 bg-[#060A13] px-3 text-sm text-white"
                />
                <input
                  required
                  placeholder="Director"
                  value={newMovieDir}
                  onChange={(e) => setNewMovieDir(e.target.value)}
                  className="min-h-[42px] rounded-xl border border-white/10 bg-[#060A13] px-3 text-sm text-white"
                />
              </div>
              <button className="min-h-[42px] rounded-xl bg-[#F97316] px-5 text-xs font-semibold text-white hover:bg-[#EA580C]">
                Add Movie
              </button>
            </form>
          </div>

          {/* Pin Home Page Top Category */}
          <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0C1322]">
            <div className="border-b border-white/[0.08] px-5 py-4">
              <h2 className="font-display text-sm font-semibold text-white">Home Page Top Category</h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Pin any category to appear first on the Home dashboard and hero Play button.
              </p>
            </div>
            <div className="divide-y divide-white/[0.06]">
              {data.categories.map((cat) => (
                <div key={cat.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-white">
                      {cat.name}{' '}
                      <span className="font-mono text-xs text-slate-500">({cat.slug})</span>
                    </p>
                    <p className="truncate text-xs text-slate-400">{cat.description}</p>
                  </div>
                  <button
                    onClick={() => handleFeatureCategory(cat.id, cat.name)}
                    className={`inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 text-xs font-semibold transition ${
                      cat.is_featured
                        ? 'bg-[#F97316] text-white'
                        : 'border border-white/10 text-slate-300 hover:bg-white/[0.06]'
                    }`}
                  >
                    <Star className={`h-3.5 w-3.5 ${cat.is_featured ? 'fill-current' : ''}`} />
                    {cat.is_featured ? 'Top on Home' : 'Pin to Home Top'}
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0C1322]">
            <div className="border-b border-white/[0.08] px-5 py-4 text-sm font-semibold text-white">
              Question Bank ({data.questions.length})
            </div>
            <div className="max-h-96 divide-y divide-white/[0.06] overflow-y-auto">
              {data.questions.map((q) => (
                <div key={q.id} className="flex items-center justify-between gap-4 px-5 py-3.5 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-white">{q.prompt}</p>
                    <p className="text-xs text-slate-500">
                      {q.mode} · {q.category_slug} · {q.difficulty}
                    </p>
                  </div>
                  <button
                    onClick={() => handleDeleteQuestion(q.id)}
                    aria-label="Delete question"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-red-500/10 hover:text-red-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Admin-Only Users Directory (Emails visible ONLY here to owner admin) */}
      {tab === 'users' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#0C1322] p-5">
            <div>
              <h2 className="font-display text-base font-semibold text-white">Registered Users (Admin Only)</h2>
              <p className="text-xs text-slate-400">
                Public leaderboards show only usernames. Email addresses are visible strictly inside this panel.
              </p>
            </div>
            <input
              type="search"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Search username or email..."
              className="min-h-[40px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 text-xs text-white sm:w-64"
            />
          </div>

          {usersError && (
            <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">
              {usersError}
            </p>
          )}

          <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0C1322]">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/[0.08] bg-[#060A13] text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">Username</th>
                    <th className="px-4 py-3 font-medium">Private Email</th>
                    <th className="px-4 py-3 font-medium">Level</th>
                    <th className="px-4 py-3 font-medium">XP</th>
                    <th className="px-4 py-3 font-medium">Coins</th>
                    <th className="px-4 py-3 font-medium">Quizzes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {adminUsers
                    .filter((u) => {
                      const q = userSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        u.username.toLowerCase().includes(q) ||
                        u.email.toLowerCase().includes(q) ||
                        u.display_name.toLowerCase().includes(q)
                      );
                    })
                    .map((u) => (
                      <tr key={u.id} className="hover:bg-white/[0.02]">
                        <td className="px-4 py-3 font-medium text-white">@{u.username}</td>
                        <td className="px-4 py-3 font-mono text-slate-300">{u.email || '—'}</td>
                        <td className="px-4 py-3 font-mono text-slate-300 tabular-nums">{u.level}</td>
                        <td className="px-4 py-3 font-mono text-[#F97316] tabular-nums">{u.xp}</td>
                        <td className="px-4 py-3 font-mono text-slate-300 tabular-nums">{u.coins}</td>
                        <td className="px-4 py-3 font-mono text-slate-300 tabular-nums">{u.quizzes_completed}</td>
                      </tr>
                    ))}
                  {adminUsers.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        No registered users found yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Moderation */}
      {tab === 'moderation' && data && (
        <div className="space-y-4">
          {data.submissions.length === 0 ? (
            <div className="rounded-2xl border border-white/[0.08] bg-[#0C1322] p-10 text-center text-sm text-slate-400">
              No community quiz submissions in the queue yet.
            </div>
          ) : (
            data.submissions.map((sub) => (
              <div key={sub.id} className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#0C1322] p-6">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-400">
                    By {sub.author_name} · {sub.mode} · {sub.category_slug}
                  </span>
                  <span className="font-semibold uppercase text-[#F97316]">{sub.status}</span>
                </div>
                <p className="font-display text-base font-semibold text-white">{sub.prompt}</p>
                <div className="grid gap-2 text-xs sm:grid-cols-2">
                  {sub.options.map((opt, idx) => (
                    <div
                      key={idx}
                      className={`rounded-lg border px-3 py-2 ${
                        idx === sub.correct_index
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                          : 'border-white/[0.06] bg-[#060A13] text-slate-400'
                      }`}
                    >
                      {opt}
                    </div>
                  ))}
                </div>
                {sub.status === 'pending' && (
                  <div className="flex gap-3 pt-2">
                    <button
                      onClick={() => handleReviewSubmission(sub.id, 'approved')}
                      className="min-h-[40px] rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-500"
                    >
                      Approve &amp; Publish
                    </button>
                    <button
                      onClick={() => handleReviewSubmission(sub.id, 'rejected')}
                      className="min-h-[40px] rounded-xl border border-red-500/40 px-4 text-xs font-semibold text-red-300 hover:bg-red-500/10"
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Bulk CSV / JSON / Excel Importer */}
      {tab === 'import' && (
        <div className="space-y-6">
          <div className="space-y-6 rounded-2xl border border-white/[0.08] bg-[#0C1322] p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-white">Bulk MCQ Importer</h2>
                <p className="mt-1 text-sm text-slate-400">
                  Select a target category below so your CSV doesn’t even need a category column. Every import is saved
                  as a batch so you can roll it back anytime.
                </p>
              </div>
              <button
                onClick={downloadCsvTemplate}
                className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap rounded-xl border border-white/15 px-4 text-xs font-medium text-white hover:bg-white/[0.06]"
              >
                <Download className="h-3.5 w-3.5" />
                CSV Template
              </button>
            </div>

            {/* Category, Mode & Batch Label Overrides */}
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="space-y-1 text-xs">
                <span className="text-slate-400">Target Category (optional override)</span>
                <select
                  value={importCategoryOverride}
                  onChange={(e) => setImportCategoryOverride(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 text-white"
                >
                  <option value="">Use CSV category_slug column</option>
                  {(data?.categories || []).map((c) => (
                    <option key={c.id} value={c.slug}>
                      {c.name} ({c.slug})
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-slate-400">Quiz Mode (optional override)</span>
                <select
                  value={importModeOverride}
                  onChange={(e) => setImportModeOverride(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 text-white"
                >
                  <option value="">Use CSV mode column</option>
                  <option value="mcq">MCQ</option>
                  <option value="emoji">Emoji</option>
                  <option value="poster">Poster</option>
                  <option value="dialogue">Dialogue</option>
                  <option value="timeline">Timeline</option>
                </select>
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-slate-400">Batch Name (for rollback)</span>
                <input
                  value={importBatchLabel}
                  onChange={(e) => setImportBatchLabel(e.target.value)}
                  placeholder="e.g. Sci-Fi Pack Dec"
                  className="min-h-[42px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 text-white"
                />
              </label>
            </div>

            <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-white/20 bg-[#060A13] p-10 text-center transition hover:border-[#F97316]">
              <Upload className="h-7 w-7 text-[#F97316]" />
              <span className="mt-3 text-sm font-medium text-white">Click to upload .csv, .json, or .xlsx</span>
              <span className="mt-1 text-xs text-slate-500">
                Required columns: prompt, option_a..d, correct_index (0–3). Category &amp; mode optional when selected above.
              </span>
              <input
                type="file"
                accept=".csv,.json,.xlsx,.xls"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFileUpload(file);
                }}
              />
            </label>

            {importRows.length > 0 && (
              <div className="space-y-4">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-slate-300 tabular-nums">
                    {importRows.filter((r) => r.valid).length} valid · {importRows.filter((r) => !r.valid).length} errors
                  </span>
                  <button
                    disabled={importing || importRows.filter((r) => r.valid).length === 0}
                    onClick={handleCommitImport}
                    className="min-h-[42px] rounded-xl bg-[#F97316] px-5 text-xs font-semibold text-white hover:bg-[#EA580C] disabled:opacity-50"
                  >
                    {importing ? 'Importing...' : `Import ${importRows.filter((r) => r.valid).length} Valid Questions`}
                  </button>
                </div>
                <div className="max-h-72 overflow-y-auto rounded-xl border border-white/[0.08]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-white/[0.08] bg-[#060A13] text-slate-400">
                      <tr>
                        <th className="px-4 py-2.5">Row</th>
                        <th className="px-4 py-2.5">Prompt</th>
                        <th className="px-4 py-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06]">
                      {importRows.map((row) => (
                        <tr key={row.rowNum}>
                          <td className="px-4 py-2.5 font-mono text-slate-400">#{row.rowNum}</td>
                          <td className="px-4 py-2.5 text-slate-200">{row.rawPrompt}</td>
                          <td className={`px-4 py-2.5 ${row.valid ? 'text-emerald-400' : 'text-red-400'}`}>
                            {row.valid ? 'Ready' : row.error}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* Import History & Rollback */}
          <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0C1322]">
            <div className="border-b border-white/[0.08] px-5 py-4">
              <h3 className="font-display text-sm font-semibold text-white">Import History &amp; Rollback</h3>
              <p className="mt-0.5 text-xs text-slate-400">
                Undo any previous bulk upload to delete all questions from that batch in one click.
              </p>
            </div>
            {(data?.importBatches || []).length === 0 ? (
              <p className="px-5 py-8 text-center text-xs text-slate-500">No bulk import batches recorded yet.</p>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {(data?.importBatches || []).map((batch) => (
                  <div key={batch.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs">
                    <div>
                      <p className="font-medium text-white">{batch.label}</p>
                      <p className="mt-0.5 text-slate-400">
                        {batch.imported_count} imported · {batch.skipped_count} skipped
                        {batch.category_slug ? ` · ${batch.category_slug}` : ''}
                        {batch.mode ? ` · ${batch.mode}` : ''}
                      </p>
                    </div>
                    {confirmRollbackId === batch.id ? (
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleRollbackBatch(batch.id)}
                          className="min-h-[34px] rounded-lg bg-red-600 px-3 font-semibold text-white hover:bg-red-500"
                        >
                          Confirm Delete
                        </button>
                        <button
                          onClick={() => setConfirmRollbackId(null)}
                          className="min-h-[34px] rounded-lg border border-white/10 px-3 text-slate-300"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setConfirmRollbackId(batch.id)}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-red-500/30 px-3 font-medium text-red-300 hover:bg-red-500/10"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Rollback Batch
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Adsterra Manager */}
      {tab === 'ads' && data && (
        <div className="space-y-6">
          {/* Spin Direct-Link Ad Card */}
          <div className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#0C1322] p-6">
            <div>
              <h3 className="font-display text-base font-semibold text-white">Daily Spin Direct-Link Ad</h3>
              <p className="mt-0.5 text-xs text-slate-400">
                Paste your Adsterra Direct Link (`https://...`). Opens automatically right after a user finishes
                spinning the Daily Prize Wheel (with a fallback button if popups are blocked).
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                type="url"
                value={spinDirectLink}
                onChange={(e) => setSpinDirectLink(e.target.value)}
                placeholder="https://your-adsterra-direct-link..."
                className="min-h-[42px] flex-1 rounded-xl border border-white/10 bg-[#060A13] px-3 font-mono text-xs text-white"
              />
              <button
                onClick={handleSaveSpinDirectLink}
                className="min-h-[42px] whitespace-nowrap rounded-xl bg-[#F97316] px-5 text-xs font-semibold text-white hover:bg-[#EA580C]"
              >
                Save Direct Link
              </button>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
          {data.adSlots.map((slot) => (
            <div key={slot.id} className="space-y-4 rounded-2xl border border-white/[0.08] bg-[#0C1322] p-6">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-display text-base font-semibold text-white">{slot.name}</h3>
                  <p className="text-xs text-slate-500">Placement: {slot.placement} · key: {slot.slot_key}</p>
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={slot.is_enabled}
                    onChange={(e) => {
                      const next = data.adSlots.map((s) =>
                        s.id === slot.id ? { ...s, is_enabled: e.target.checked } : s,
                      );
                      setData({ ...data, adSlots: next });
                    }}
                  />
                  Enabled
                </label>
              </div>
              <div className="grid gap-3 text-xs">
                <textarea
                  rows={3}
                  placeholder="Paste Adsterra Zone ID or full atOptions banner <script> code"
                  value={slot.zone_id}
                  onChange={(e) => {
                    const next = data.adSlots.map((s) =>
                      s.id === slot.id ? { ...s, zone_id: e.target.value } : s,
                    );
                    setData({ ...data, adSlots: next });
                  }}
                  className="w-full rounded-xl border border-white/10 bg-[#060A13] p-3 font-mono text-[11px] text-white"
                />
                {(() => {
                  const parsed = parseAdsterraBanner(slot.zone_id);
                  if (parsed) {
                    return (
                      <p className="text-[11px] text-emerald-400">
                        Banner detected: {parsed.width}×{parsed.height} iframe · key {parsed.key.slice(0, 8)}…
                      </p>
                    );
                  }
                  if (slot.zone_id && /[<>]/.test(slot.zone_id)) {
                    return (
                      <p className="text-[11px] text-amber-400">
                        Could not parse Adsterra snippet. Include both the atOptions key and https:// script src.
                      </p>
                    );
                  }
                  return null;
                })()}
                <input
                  placeholder="Format (728x90)"
                  value={slot.format}
                  onChange={(e) => {
                    const next = data.adSlots.map((s) =>
                      s.id === slot.id ? { ...s, format: e.target.value } : s,
                    );
                    setData({ ...data, adSlots: next });
                  }}
                  className="min-h-[40px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 text-white sm:w-48"
                />
                <div className="space-y-2 pt-1">
                  <p className="text-[11px] font-medium text-slate-400">Show banner in sections:</p>
                  <div className="flex flex-wrap gap-2">
                    {AD_PAGE_OPTIONS.map((opt) => {
                      const current = slot.target_pages ?? ['home', 'play', 'leaderboard'];
                      const checked = current.includes(opt.key);
                      return (
                        <label
                          key={opt.key}
                          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] transition ${
                            checked
                              ? 'border-[#F97316]/50 bg-[#F97316]/10 text-[#F97316]'
                              : 'border-white/10 bg-[#060A13] text-slate-400'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const nextPages = e.target.checked
                                ? Array.from(new Set([...current, opt.key]))
                                : current.filter((p) => p !== opt.key);
                              const next = data.adSlots.map((s) =>
                                s.id === slot.id ? { ...s, target_pages: nextPages } : s,
                              );
                              setData({ ...data, adSlots: next });
                            }}
                            className="accent-[#F97316]"
                          />
                          {opt.label}
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>
              <button
                onClick={() => handleUpdateAdSlot(slot)}
                className="min-h-[40px] rounded-xl bg-white/[0.08] px-4 text-xs font-semibold text-white hover:bg-white/[0.14]"
              >
                Save Slot
              </button>
            </div>
          ))}
          </div>
        </div>
      )}

      {/* Announcements & Branding */}
      {tab === 'announcements' && (
        <div className="grid gap-6 md:grid-cols-2">
          <form onSubmit={handleCreateAnnouncement} className="space-y-4 rounded-2xl border border-white/[0.08] bg-[#0C1322] p-6">
            <h2 className="font-display text-lg font-semibold text-white">New Winner Shoutout / Update</h2>
            <select
              value={annKind}
              onChange={(e) => setAnnKind(e.target.value as 'winner' | 'event' | 'update' | 'shoutout')}
              className="min-h-[42px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 text-sm text-white"
            >
              <option value="winner">Winner Announcement</option>
              <option value="shoutout">Shoutout</option>
              <option value="event">Tournament Event</option>
              <option value="update">Platform Update</option>
            </select>
            <input
              required
              placeholder="Title"
              value={annTitle}
              onChange={(e) => setAnnTitle(e.target.value)}
              className="min-h-[42px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 text-sm text-white"
            />
            <textarea
              required
              rows={3}
              placeholder="Announcement body"
              value={annBody}
              onChange={(e) => setAnnBody(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-[#060A13] p-3 text-sm text-white"
            />
            <input
              placeholder="Featured username (optional)"
              value={annUser}
              onChange={(e) => setAnnUser(e.target.value)}
              className="min-h-[42px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 text-sm text-white"
            />
            <button className="min-h-[44px] rounded-xl bg-[#F97316] px-5 text-xs font-semibold text-white hover:bg-[#EA580C]">
              Publish Announcement
            </button>
          </form>

          <form onSubmit={handleSaveBranding} className="space-y-4 rounded-2xl border border-white/[0.08] bg-[#0C1322] p-6">
            <h2 className="font-display text-lg font-semibold text-white">Platform Branding</h2>
            <label className="block space-y-1.5 text-sm">
              <span className="text-slate-400">Product name</span>
              <input
                required
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                className="min-h-[42px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 text-white"
              />
            </label>
            <label className="block space-y-1.5 text-sm">
              <span className="text-slate-400">Tagline</span>
              <input
                required
                value={brandTagline}
                onChange={(e) => setBrandTagline(e.target.value)}
                className="min-h-[42px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 text-white"
              />
            </label>
            <button className="min-h-[44px] rounded-xl bg-white/[0.08] px-5 text-xs font-semibold text-white hover:bg-white/[0.14]">
              Save Branding
            </button>
          </form>
        </div>
      )}

      {/* Database Setup & Audit Logs */}
      {tab === 'database' && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-white/[0.08] bg-[#0C1322] p-6">
            <h2 className="font-display text-lg font-semibold text-white">Supabase Connection</h2>
            <div className="mt-4 grid gap-4 text-sm sm:grid-cols-3">
              <div className="rounded-xl bg-[#060A13] p-4">
                <p className="text-xs text-slate-400">Project URL</p>
                <p className="mt-1 truncate font-mono text-xs text-white">{health?.supabaseUrl}</p>
              </div>
              <div className="rounded-xl bg-[#060A13] p-4">
                <p className="text-xs text-slate-400">SQL Migrations</p>
                <p className={`mt-1 text-sm font-semibold ${health?.migrationsApplied ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {health?.migrationsApplied ? 'Applied' : 'Ready to run in SQL Editor'}
                </p>
              </div>
              <div className="rounded-xl bg-[#060A13] p-4">
                <p className="text-xs text-slate-400">Security Mode</p>
                <p className="mt-1 text-sm font-semibold text-emerald-400">
                  Publishable Key + RLS
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">No service-role key needed</p>
              </div>
            </div>

            {migrations.length > 0 && (
              <div className="mt-6 space-y-3">
                <p className="text-xs text-slate-400">
                  One-click setup: copy <strong className="text-white">setup_all.sql</strong>, paste it into your
                  Supabase Dashboard → SQL Editor, and click <strong className="text-white">Run</strong> once.
                </p>
                {migrations.map((m) => (
                  <div
                    key={m.name}
                    className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-[#060A13] px-4 py-3 text-sm"
                  >
                    <span className="font-mono text-xs text-slate-200">{m.name}</span>
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(m.sql).catch(() => {});
                        setCopiedSql(m.name);
                        setTimeout(() => setCopiedSql(null), 1800);
                      }}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-white/[0.07] px-3 text-xs text-white hover:bg-white/[0.12]"
                    >
                      {copiedSql === m.name ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedSql === m.name ? 'Copied SQL' : 'Copy SQL'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {data && (
            <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0C1322]">
              <div className="border-b border-white/[0.08] px-5 py-4 text-sm font-semibold text-white">
                Audit Logs ({data.auditLogs.length})
              </div>
              <div className="max-h-72 divide-y divide-white/[0.06] overflow-y-auto text-xs">
                {data.auditLogs.length === 0 ? (
                  <p className="p-5 text-slate-400">No privileged actions recorded yet.</p>
                ) : (
                  data.auditLogs.map((log) => (
                    <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                      <span className="font-mono text-white">{log.action}</span>
                      <span className="text-slate-400">
                        {log.actor_email} · {log.target_type}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
