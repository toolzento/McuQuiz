import React, { useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { Check, Copy, Play, Swords, Users } from 'lucide-react';
import { supabase } from '../lib/supabase.ts';
import { apiFetch } from '../lib/api.ts';
import { sfx } from '../lib/sound.ts';
import type { PublicQuestion, QuizMode, UserProfile } from '../lib/types.ts';

interface Props {
  profile: UserProfile;
  initialRoomCode?: string;
}

interface RoomPlayer {
  id: string;
  name: string;
  avatarColor: string;
  score: number;
  isHost: boolean;
}

export const MultiplayerView: React.FC<Props> = ({ profile, initialRoomCode = '' }) => {
  const [roomCode, setRoomCode] = useState(initialRoomCode.toUpperCase());
  const [activeRoom, setActiveRoom] = useState<string | null>(null);
  const [mode, setMode] = useState<QuizMode>('mcq');
  const [isHost, setIsHost] = useState(false);
  const [connected, setConnected] = useState(false);
  const [players, setPlayers] = useState<RoomPlayer[]>([]);
  const [stage, setStage] = useState<'LOBBY' | 'WAITING' | 'PLAYING' | 'FINISHED'>('LOBBY');
  const [deck, setDeck] = useState<PublicQuestion[]>([]);
  const [qIndex, setQIndex] = useState(0);
  const [answered, setAnswered] = useState<number | null>(null);
  const [correctIdx, setCorrectIdx] = useState<number | null>(null);
  const [myScore, setMyScore] = useState(0);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const channelRef = useRef<RealtimeChannel | null>(null);
  const qStartRef = useRef<number>(Date.now());

  const cleanupChannel = () => {
    if (channelRef.current) {
      supabase.removeChannel(channelRef.current);
      channelRef.current = null;
    }
    setConnected(false);
  };

  useEffect(() => {
    return () => cleanupChannel();
  }, []);

  const joinChannel = async (code: string, hostFlag: boolean, chosenMode: QuizMode) => {
    setError('');
    cleanupChannel();
    const cleanCode = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (cleanCode.length < 4) {
      setError('Enter a valid 4–6 character room code.');
      return;
    }

    const channel = supabase.channel(`cinequiz_room:${cleanCode}`, {
      config: { presence: { key: profile.id } },
    });

    const syncPresence = () => {
      const state = channel.presenceState<RoomPlayer>();
      const list: RoomPlayer[] = [];
      for (const [, metas] of Object.entries(state)) {
        const latest = metas[metas.length - 1];
        if (latest) {
          list.push(latest);
        }
      }
      setPlayers((prev) => {
        const prevScores = new Map(prev.map((p) => [p.id, p.score]));
        return list.map((p) => ({
          ...p,
          score: Math.max(prevScores.get(p.id) || 0, p.score || 0),
        }));
      });
    };

    channel
      .on('presence', { event: 'sync' }, syncPresence)
      .on('broadcast', { event: 'match:start' }, ({ payload }) => {
        if (payload?.deck) {
          setDeck(payload.deck as PublicQuestion[]);
          setMode((payload.mode as QuizMode) || 'mcq');
          setQIndex(0);
          setMyScore(0);
          setAnswered(null);
          setCorrectIdx(null);
          setPlayers((prev) => prev.map((p) => ({ ...p, score: 0 })));
          qStartRef.current = Date.now();
          setStage('PLAYING');
        }
      })
      .on('broadcast', { event: 'player:score' }, ({ payload }) => {
        const { playerId, score } = payload as { playerId: string; score: number };
        setPlayers((prev) =>
          prev.map((p) => (p.id === playerId ? { ...p, score: Math.max(p.score, score) } : p)),
        );
      })
      .on('broadcast', { event: 'match:next' }, ({ payload }) => {
        const nextIndex = Number(payload?.index);
        setQIndex(nextIndex);
        setAnswered(null);
        setCorrectIdx(null);
        qStartRef.current = Date.now();
      })
      .on('broadcast', { event: 'match:finish' }, () => {
        sfx.victory();
        setStage('FINISHED');
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          setConnected(true);
          await channel.track({
            id: profile.id,
            name: profile.display_name,
            avatarColor: profile.avatar_color,
            score: 0,
            isHost: hostFlag,
          });
        }
      });

    channelRef.current = channel;
    setActiveRoom(cleanCode);
    setRoomCode(cleanCode);
    setIsHost(hostFlag);
    setMode(chosenMode);
    setStage('WAITING');
  };

  const handleCreateRoom = () => {
    const code = Math.random().toString(36).slice(2, 8).toUpperCase();
    joinChannel(code, true, mode);
  };

  const handleStartMatch = async () => {
    if (!activeRoom || !channelRef.current) return;
    setError('');
    try {
      const { deck: fetchedDeck } = await apiFetch<{ deck: PublicQuestion[] }>(
        `/api/multiplayer/deck?mode=${mode}&seed=${activeRoom}_${Date.now()}`,
      );
      setDeck(fetchedDeck);
      setQIndex(0);
      setMyScore(0);
      setAnswered(null);
      setCorrectIdx(null);
      setPlayers((prev) => prev.map((p) => ({ ...p, score: 0 })));
      qStartRef.current = Date.now();
      setStage('PLAYING');
      await channelRef.current.send({
        type: 'broadcast',
        event: 'match:start',
        payload: { deck: fetchedDeck, mode },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start match.');
    }
  };

  const handleAnswer = async (idx: number) => {
    if (answered !== null || !deck[qIndex]) return;
    setAnswered(idx);
    const responseMs = Math.max(0, Date.now() - qStartRef.current);
    try {
      const res = await apiFetch<{ isCorrect: boolean; correctIndex: number; points: number }>(
        '/api/multiplayer/check',
        {
          method: 'POST',
          body: JSON.stringify({ questionId: deck[qIndex].id, selectedIndex: idx, responseMs }),
        },
      );
      setCorrectIdx(res.correctIndex);
      if (res.isCorrect) sfx.correct();
      else sfx.wrong();
      const updated = myScore + res.points;
      setMyScore(updated);
      setPlayers((prev) => prev.map((p) => (p.id === profile.id ? { ...p, score: updated } : p)));
      await channelRef.current?.send({
        type: 'broadcast',
        event: 'player:score',
        payload: { playerId: profile.id, score: updated },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not check answer.');
    }
  };

  const handleAdvance = async () => {
    if (!channelRef.current) return;
    if (qIndex < deck.length - 1) {
      const next = qIndex + 1;
      setQIndex(next);
      setAnswered(null);
      setCorrectIdx(null);
      qStartRef.current = Date.now();
      await channelRef.current.send({ type: 'broadcast', event: 'match:next', payload: { index: next } });
    } else {
      setStage('FINISHED');
      await channelRef.current.send({ type: 'broadcast', event: 'match:finish', payload: {} });
    }
  };

  const copyInvite = () => {
    if (!activeRoom) return;
    const url = `${window.location.origin}/?room=${activeRoom}`;
    navigator.clipboard.writeText(url).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const leaveRoom = () => {
    cleanupChannel();
    setActiveRoom(null);
    setPlayers([]);
    setStage('LOBBY');
  };

  const sortedPlayers = [...players].sort((a, b) => b.score - a.score);
  const currentQ = deck[qIndex];

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-8">
      <div>
        <h1 className="font-display text-3xl font-bold text-white">1v1 Live Arena</h1>
        <p className="mt-1 text-sm text-slate-400">
          Powered directly by Supabase Realtime Presence and Broadcast channels. Share a room code with a friend
          to duel live.
        </p>
      </div>

      {stage === 'LOBBY' && (
        <div className="grid gap-6 md:grid-cols-2">
          <div className="rounded-3xl border border-white/[0.08] bg-[#0C1322] p-7">
            <p className="text-xs font-medium text-[#F97316]">Host a match</p>
            <h2 className="mt-2 font-display text-xl font-semibold text-white">Create private room</h2>
            <label className="mt-5 block space-y-2 text-sm">
              <span className="text-slate-400">Quiz mode</span>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as QuizMode)}
                className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 text-sm text-white"
              >
                <option value="mcq">Standard MCQ</option>
                <option value="emoji">Emoji Puzzle</option>
                <option value="poster">Poster Mystery</option>
                <option value="dialogue">Dialogue Booth</option>
                <option value="timeline">Timeline Reels</option>
              </select>
            </label>
            <button
              onClick={handleCreateRoom}
              className="mt-6 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#F97316] text-sm font-semibold text-white transition hover:bg-[#EA580C]"
            >
              <Swords className="h-4 w-4" />
              Create Room
            </button>
          </div>

          <div className="rounded-3xl border border-white/[0.08] bg-[#0C1322] p-7">
            <p className="text-xs font-medium text-slate-400">Join a friend</p>
            <h2 className="mt-2 font-display text-xl font-semibold text-white">Enter room code</h2>
            <label className="mt-5 block space-y-2 text-sm">
              <span className="text-slate-400">Room code</span>
              <input
                value={roomCode}
                onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                placeholder="e.g. A7K9P2"
                maxLength={6}
                className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#060A13] px-4 font-mono text-base uppercase tracking-widest text-white"
              />
            </label>
            <button
              onClick={() => joinChannel(roomCode, false, mode)}
              className="mt-6 min-h-[48px] w-full rounded-xl border border-white/15 bg-white/[0.05] text-sm font-semibold text-white transition hover:bg-white/[0.1]"
            >
              Join Live Room
            </button>
          </div>
        </div>
      )}

      {error && (
        <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>
      )}

      {stage === 'WAITING' && activeRoom && (
        <div className="space-y-6 rounded-3xl border border-white/[0.08] bg-[#0C1322] p-7">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs text-slate-400">
                {connected ? 'Connected to Supabase Realtime' : 'Connecting...'} · {mode.toUpperCase()}
              </p>
              <h2 className="mt-1 font-mono text-3xl font-bold tracking-widest text-white">{activeRoom}</h2>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={copyInvite}
                className="inline-flex min-h-[42px] items-center gap-2 whitespace-nowrap rounded-xl border border-white/15 bg-white/[0.04] px-4 text-xs font-medium text-white hover:bg-white/[0.08]"
              >
                {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                {copied ? 'Copied link' : 'Copy invite'}
              </button>
              <button
                onClick={leaveRoom}
                className="min-h-[42px] rounded-xl px-4 text-xs font-medium text-slate-400 hover:text-white"
              >
                Leave
              </button>
            </div>
          </div>

          <div className="space-y-3 border-t border-white/[0.08] pt-5">
            <p className="flex items-center gap-2 text-xs font-medium text-slate-400">
              <Users className="h-4 w-4" />
              Players in room ({players.length})
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              {players.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-[#060A13] px-4 py-3"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold text-white"
                      style={{ backgroundColor: p.avatarColor }}
                    >
                      {p.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="text-sm font-medium text-white">{p.name}</span>
                  </div>
                  <span className="text-xs text-slate-400">{p.isHost ? 'Host' : 'Ready'}</span>
                </div>
              ))}
            </div>
          </div>

          {isHost ? (
            <button
              onClick={handleStartMatch}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#F97316] px-6 text-sm font-semibold text-white transition hover:bg-[#EA580C]"
            >
              <Play className="h-4 w-4" />
              Start Live Match (5 Questions)
            </button>
          ) : (
            <p className="text-sm text-slate-400">Waiting for the host to start the match...</p>
          )}
        </div>
      )}

      {stage === 'PLAYING' && currentQ && (
        <div className="space-y-5">
          {/* Live Scoreboard */}
          <div className="flex flex-wrap gap-3">
            {sortedPlayers.map((p) => (
              <div
                key={p.id}
                className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-[#0C1322] px-4 py-2.5 text-sm"
              >
                <span className="font-medium text-white">{p.name}</span>
                <span className="font-mono font-semibold text-[#F97316] tabular-nums">{p.score} pts</span>
              </div>
            ))}
          </div>

          <div className="space-y-5 rounded-3xl border border-white/[0.08] bg-[#0C1322] p-6 sm:p-8">
            <p className="text-xs text-slate-400 tabular-nums">
              Round {qIndex + 1} / {deck.length} · Room {activeRoom}
            </p>
            {currentQ.media_clue && !currentQ.media_clue.startsWith('/') && (
              <p className="rounded-xl bg-[#060A13] p-5 text-center text-2xl text-white">{currentQ.media_clue}</p>
            )}
            <h2 className="font-display text-xl font-semibold text-white">{currentQ.prompt}</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {currentQ.options.map((opt, idx) => {
                let cls = 'border-white/10 bg-[#060A13] text-slate-200 hover:border-[#F97316]';
                if (answered !== null && correctIdx !== null) {
                  if (idx === correctIdx) cls = 'border-emerald-500/70 bg-emerald-500/15 text-emerald-100';
                  else if (idx === answered) cls = 'border-red-500/70 bg-red-500/15 text-red-100';
                  else cls = 'border-white/[0.05] bg-[#060A13] text-slate-500';
                }
                return (
                  <button
                    key={idx}
                    disabled={answered !== null}
                    onClick={() => handleAnswer(idx)}
                    className={`min-h-[54px] rounded-xl border px-4 py-3 text-left text-sm font-medium transition ${cls}`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
            {isHost && answered !== null && (
              <button
                onClick={handleAdvance}
                className="min-h-[46px] rounded-xl bg-[#F97316] px-6 text-sm font-semibold text-white hover:bg-[#EA580C]"
              >
                {qIndex < deck.length - 1 ? 'Next Round (Sync All)' : 'Finish Match'}
              </button>
            )}
          </div>
        </div>
      )}

      {stage === 'FINISHED' && (
        <div className="space-y-6 rounded-3xl border border-white/[0.08] bg-[#0C1322] p-8 text-center">
          <p className="text-xs font-medium text-[#F97316]">Final Standings · Room {activeRoom}</p>
          <div className="mx-auto max-w-md space-y-2.5 text-left">
            {sortedPlayers.map((p, idx) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-[#060A13] px-4 py-3.5"
              >
                <span className="font-medium text-white">
                  #{idx + 1} · {p.name}
                </span>
                <span className="font-mono font-semibold text-[#F97316] tabular-nums">{p.score} pts</span>
              </div>
            ))}
          </div>
          <div className="flex justify-center gap-3">
            {isHost && (
              <button
                onClick={handleStartMatch}
                className="min-h-[46px] rounded-xl bg-[#F97316] px-6 text-sm font-semibold text-white hover:bg-[#EA580C]"
              >
                Rematch
              </button>
            )}
            <button
              onClick={leaveRoom}
              className="min-h-[46px] rounded-xl border border-white/15 px-6 text-sm font-medium text-white hover:bg-white/[0.06]"
            >
              Exit Arena
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
