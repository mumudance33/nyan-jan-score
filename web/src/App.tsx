import { useCallback, useEffect, useState, type FormEvent } from 'react';
import GameSetup, { type NewMatchSetup } from './components/GameSetup';
import SeatSetup from './components/SeatSetup';
import HalfGameResults from './components/HalfGameResults';
import MahjongTable from './components/MahjongTable';
import RecordsPage from './components/RecordsPage';
import { db, type LastSetup, type RosterPlayer } from './db/mahjongDb';
import type { ManualCorrection, Match, RoundAction, RoundEvent, RoundState, SettlementResult } from './types/mahjong';
import {
  applyManualCorrection,
  applyRoundAction,
  cancelRiichi,
  declareRiichi,
  resumeRoundAfterCancelledSettlement,
  undoRoundProgress,
} from './utils/mahjongEngine';
import { calculateSettlement } from './utils/settlement';
import { appVersion, updateApp } from './utils/appUpdate';

type Page = 'HOME' | 'SETUP' | 'SEATS' | 'NEXT_SEATS' | 'TABLE' | 'RECORDS';
type PreparedMatch = NewMatchSetup & { initialPlayerIds: string[]; dealerId: string };

function localDateKey(date = new Date()): string {
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
}

function makeId(): string {
  return crypto.randomUUID();
}

function eventTime(events: RoundEvent[]): string {
  const lastTime = events.reduce((latest, event) => Math.max(latest, Date.parse(event.occurredAt)), 0);
  return new Date(Math.max(Date.now(), lastTime + 1)).toISOString();
}

function formatPoints(value: number): string {
  return `${value > 0 ? '+' : ''}${new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 1 }).format(value)}pt`;
}

function formatSettlement(settlement: SettlementResult): string {
  return settlement.results.map((result) => `${result.rank}位 ${result.name}: ${formatPoints(result.totalPoints)}`).join('\n');
}

export default function App() {
  const [page, setPage] = useState<Page>('HOME');
  const [matches, setMatches] = useState<Match[]>([]);
  const [activeMatches, setActiveMatches] = useState<Match[]>([]);
  const [lastSetup, setLastSetup] = useState<LastSetup>();
  const [playerRoster, setPlayerRoster] = useState<RosterPlayer[]>([]);
  const [currentMatchId, setCurrentMatchId] = useState('');
  const [currentHalfGameId, setCurrentHalfGameId] = useState('');
  const [currentEvents, setCurrentEvents] = useState<RoundEvent[]>([]);
  const [pendingSetup, setPendingSetup] = useState<PreparedMatch | null>(null);
  const [draftSetup, setDraftSetup] = useState<NewMatchSetup | null>(null);
  const [pendingKyotaku, setPendingKyotaku] = useState<Record<string, number>>({});
  const [memo, setMemo] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [updating, setUpdating] = useState(false);

  const refreshMatches = useCallback(async () => {
    const [allMatches, active, savedSetup, roster] = await Promise.all([
      db.getMatches(),
      db.getActiveMatches(),
      db.getLastSetup(),
      db.getPlayerRoster(),
    ]);
    setMatches(allMatches);
    setActiveMatches(active);
    setLastSetup(savedSetup);
    setPlayerRoster(roster);
  }, []);

  const refreshAfterImport = useCallback(async () => {
    await refreshMatches();
    setMemo(await db.loadLocalMemo());
    setPendingSetup(null);
    setDraftSetup(null);
    setCurrentMatchId('');
    setCurrentHalfGameId('');
    setCurrentEvents([]);
  }, [refreshMatches]);

  useEffect(() => {
    let active = true;
    Promise.all([db.getMatches(), db.getActiveMatches(), db.getLastSetup(), db.loadLocalMemo(), db.getPlayerRoster()])
      .then(([allMatches, activeGames, savedSetup, savedMemo, roster]) => {
        if (!active) return;
        setMatches(allMatches);
        setActiveMatches(activeGames);
        setLastSetup(savedSetup);
        setPlayerRoster(roster);
        setMemo(savedMemo);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : '端末内のデータを読み込めませんでした。');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const currentMatch = matches.find((match) => match.id === currentMatchId);
  const currentHalfGame = currentMatch?.halfGames.find((halfGame) => halfGame.id === currentHalfGameId);

  async function openTable(match: Match, halfGameId: string) {
    setError('');
    setStatus('');
    try {
      const saved = await db.getMatch(match.id);
      if (!saved) throw new Error('対局が見つかりません。');
      const events = await db.getMatchEvents(saved.id, halfGameId);
      setCurrentMatchId(saved.id);
      setCurrentHalfGameId(halfGameId);
      setCurrentEvents(events);
      setPage('TABLE');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '対局を開けませんでした。');
    }
  }

  async function startNewMatch(setup: PreparedMatch) {
    setBusy(true);
    setError('');
    try {
      const active = await db.getActiveMatches();
      if (active.length > 0) {
        setPendingSetup(setup);
        setActiveMatches(active);
        setPendingKyotaku(Object.fromEntries(active.map((match) => [
          match.id,
          match.halfGames.find((halfGame) => halfGame.status === 'IN_PROGRESS')?.state.kyotaku ?? 0,
        ])));
        setPage('HOME');
        return;
      }

      const now = new Date();
      const existing = await db.getMatches();
      const dateKey = localDateKey(now);
      const usedTitles = new Set(existing.map((match) => match.title));
      let title = setup.title || dateKey;
      if (!setup.title && usedTitles.has(title)) {
        let suffix = 2;
        while (usedTitles.has(`${dateKey}-${suffix}`)) suffix += 1;
        title = `${dateKey}-${suffix}`;
      }
      const matchId = makeId();
      const halfGameId = makeId();
      const players = setup.players.map((player) => ({ ...player }));
      const state: RoundState = {
        playerCount: setup.rules.playerCount,
        players: setup.initialPlayerIds.map((id) => {
          const player = players.find((candidate) => candidate.id === id);
          if (!player) throw new Error('最初の半荘のメンバーが見つかりません。');
          return { ...player, score: setup.rules.initialPoints };
        }),
        dealerIndex: setup.initialPlayerIds.indexOf(setup.dealerId),
        roundWind: 0,
        roundNumber: 1,
        honba: 0,
        kyotaku: 0,
        ended: false,
      };
      if (state.dealerIndex < 0 || state.players.length !== setup.rules.playerCount || new Set(setup.initialPlayerIds).size !== state.players.length) {
        throw new Error('席順または起家の指定が正しくありません。');
      }
      const match: Match = {
        id: matchId,
        title,
        status: 'IN_PROGRESS',
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
        rules: structuredClone(setup.rules),
        players,
        halfGames: [{
          id: halfGameId,
          number: 1,
          startedAt: now.toISOString(),
          status: 'IN_PROGRESS',
          state,
        }],
      };
      await db.createMatch(match);
      await refreshMatches();
      setPendingSetup(null);
      setDraftSetup(null);
      setPage('TABLE');
      setCurrentMatchId(matchId);
      setCurrentHalfGameId(halfGameId);
      setCurrentEvents([]);
      setStatus(`「${title}」を開始しました。`);
    } finally {
      setBusy(false);
    }
  }

  async function resolveActiveMatch(match: Match, action: 'FINISH' | 'DELETE') {
    setError('');
    if (action === 'DELETE') {
      const accepted = window.confirm(`「${match.title}」の進行中データと局の記録をすべて削除します。この操作は取り消せません。削除しますか？`);
      if (!accepted) return;
      setBusy(true);
      try {
        await db.deleteMatch(match.id);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : '対局を削除できませんでした。');
        return;
      } finally {
        setBusy(false);
      }
    } else {
      const halfGame = match.halfGames.find((candidate) => candidate.status === 'IN_PROGRESS');
      if (!halfGame) {
        if (match.halfGames.length === 0 || match.halfGames.some((candidate) => candidate.status !== 'SETTLED')) {
          setError(`「${match.title}」に終了できる精算済み半荘がありません。`);
          return;
        }
        const accepted = window.confirm(`「${match.title}」の精算済み半荘を確認し、対局を終了しますか？`);
        if (!accepted) return;
        setBusy(true);
        try {
          await db.finishMatch(match.id);
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : '対局を終了できませんでした。');
          return;
        } finally {
          setBusy(false);
        }
      } else {
        let preview: SettlementResult;
        try {
          const kyotaku = pendingKyotaku[match.id] ?? halfGame.state.kyotaku;
          if (!Number.isSafeInteger(kyotaku) || kyotaku < 0) throw new Error('供託本数は0以上の整数で入力してください。');
          preview = calculateSettlement({ ...halfGame.state, kyotaku }, match.rules);
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : '現在点を精算できませんでした。');
          return;
        }
        const accepted = window.confirm(
          `「${match.title}」を現在点で精算して終了します。\n${formatSettlement(preview)}\n\n精算して終了しますか？`,
        );
        if (!accepted) return;
        setBusy(true);
        try {
          await db.finishAtCurrentPoints(match.id, halfGame.id, pendingKyotaku[match.id]);
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : '現在点で精算できませんでした。');
          return;
        } finally {
          setBusy(false);
        }
      }
    }

    try {
      await refreshMatches();
      const remaining = await db.getActiveMatches();
      setActiveMatches(remaining);
      if (remaining.length === 0 && pendingSetup) {
        await startNewMatch(pendingSetup);
      } else if (action === 'DELETE') {
        setStatus(`「${match.title}」を削除しました。`);
      } else {
        setStatus(`「${match.title}」を現在点で精算して終了しました。`);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '対局一覧を更新できませんでした。');
    }
  }

  async function commitAction(action: RoundAction) {
    if (!currentMatch) throw new Error('対局が読み込まれていません。');
    const saved = await db.getMatch(currentMatch.id);
    if (!saved || saved.status !== 'IN_PROGRESS') throw new Error('進行中の対局が見つかりません。');
    const halfGame = saved.halfGames.find((candidate) => candidate.id === currentHalfGameId);
    if (!halfGame) throw new Error('進行中の半荘が見つかりません。');
    const events = await db.getMatchEvents(saved.id, currentHalfGameId);
    const transition = applyRoundAction(halfGame.state, saved.rules, action, {
      id: makeId(),
      matchId: saved.id,
      halfGameId: currentHalfGameId,
      occurredAt: eventTime(events),
    });
    await db.commitRound(saved.id, currentHalfGameId, transition.state, transition.event, transition.event.occurredAt);
    await refreshMatches();
    setCurrentEvents(await db.getMatchEvents(saved.id, currentHalfGameId));
  }

  async function commitCorrection(correction: ManualCorrection) {
    if (!currentMatch) throw new Error('対局が読み込まれていません。');
    const saved = await db.getMatch(currentMatch.id);
    if (!saved || saved.status !== 'IN_PROGRESS') throw new Error('進行中の対局が見つかりません。');
    const halfGame = saved.halfGames.find((candidate) => candidate.id === currentHalfGameId);
    if (!halfGame || halfGame.status !== 'IN_PROGRESS') throw new Error('進行中の半荘が見つかりません。');
    const events = await db.getMatchEvents(saved.id, currentHalfGameId);
    const transition = applyManualCorrection(halfGame.state, correction, {
      id: makeId(),
      matchId: saved.id,
      halfGameId: currentHalfGameId,
      occurredAt: eventTime(events),
    });
    await db.commitRound(saved.id, currentHalfGameId, transition.state, transition.event, transition.event.occurredAt);
    await refreshMatches();
    setCurrentEvents(await db.getMatchEvents(saved.id, currentHalfGameId));
  }

  async function commitRiichi(playerId: string, cancel: boolean) {
    if (!currentMatch) throw new Error('対局が読み込まれていません。');
    const saved = await db.getMatch(currentMatch.id);
    const half = saved?.halfGames.find((candidate) => candidate.id === currentHalfGameId);
    if (!saved || saved.status !== 'IN_PROGRESS' || !half || half.status !== 'IN_PROGRESS') {
      throw new Error('進行中の半荘が見つかりません。');
    }
    const events = await db.getMatchEvents(saved.id, currentHalfGameId);
    const transition = (cancel ? cancelRiichi : declareRiichi)(half.state, saved.rules, playerId, {
      id: makeId(), matchId: saved.id, halfGameId: currentHalfGameId, occurredAt: eventTime(events),
    });
    await db.commitRound(saved.id, currentHalfGameId, transition.state, transition.event, transition.event.occurredAt);
    await refreshMatches();
    setCurrentEvents(await db.getMatchEvents(saved.id, currentHalfGameId));
  }

  async function undoLatestProgress() {
    if (!currentMatch) throw new Error('対局が読み込まれていません。');
    const saved = await db.getMatch(currentMatch.id);
    const halfGame = saved?.halfGames.find((candidate) => candidate.id === currentHalfGameId);
    if (!saved || !halfGame) throw new Error('進行中の半荘が見つかりません。');
    const events = await db.getMatchEvents(saved.id, currentHalfGameId);
    const undoneIds = new Set(events.flatMap((event) => event.undoOf ? [event.undoOf] : []));
    let targetIndex = -1;
    for (let index = events.length - 1; index >= 0; index -= 1) {
      const event = events[index];
      if (['WIN', 'DRAW', 'ABORTIVE_DRAW', 'CHONBO'].includes(event.type) && !undoneIds.has(event.id)) {
        targetIndex = index;
        break;
      }
    }
    if (targetIndex < 0) throw new Error('戻せる局進行がありません。');
    const target = events[targetIndex];
    const transition = undoRoundProgress(halfGame.state, target, events.slice(targetIndex + 1), {
      id: makeId(),
      matchId: saved.id,
      halfGameId: currentHalfGameId,
      occurredAt: eventTime(events),
    });
    await db.commitRound(saved.id, currentHalfGameId, transition.state, transition.event, transition.event.occurredAt);
    await refreshMatches();
    setCurrentEvents(await db.getMatchEvents(saved.id, currentHalfGameId));
  }

  async function resumeRound() {
    if (!currentMatch) throw new Error('対局が読み込まれていません。');
    const saved = await db.getMatch(currentMatch.id);
    const halfGame = saved?.halfGames.find((candidate) => candidate.id === currentHalfGameId);
    if (!saved || !halfGame) throw new Error('進行中の半荘が見つかりません。');
    const events = await db.getMatchEvents(saved.id, currentHalfGameId);
    const transition = resumeRoundAfterCancelledSettlement(halfGame.state, {
      id: makeId(),
      matchId: saved.id,
      halfGameId: currentHalfGameId,
      occurredAt: eventTime(events),
    });
    await db.commitRound(saved.id, currentHalfGameId, transition.state, transition.event, transition.event.occurredAt);
    await refreshMatches();
    setCurrentEvents(await db.getMatchEvents(saved.id, currentHalfGameId));
  }

  async function settleCurrentHalfGame(remainingKyotaku: number) {
    if (!currentMatch) throw new Error('対局が読み込まれていません。');
    await db.settleHalfGame(currentMatch.id, currentHalfGameId, remainingKyotaku);
    await refreshMatches();
  }

  async function startNextHalf(playerOrder: string[], dealerPlayerId: string) {
    if (!currentMatch) throw new Error('対局が読み込まれていません。');
    const halfGameId = await db.startNextHalf(currentMatch.id, currentHalfGameId, playerOrder, dealerPlayerId);
    await refreshMatches();
    setCurrentHalfGameId(halfGameId);
    setCurrentEvents([]);
  }

  async function finishCurrentMatch() {
    if (!currentMatch) throw new Error('対局が読み込まれていません。');
    await db.finishMatch(currentMatch.id);
    await refreshMatches();
    setPage('HOME');
    setCurrentMatchId('');
    setCurrentHalfGameId('');
    setStatus(`「${currentMatch.title}」を終了し、履歴に保存しました。`);
  }

  async function deleteMatch(match: Match) {
    await db.deleteMatch(match.id);
    if (page === 'TABLE' && currentMatchId === match.id) {
      setCurrentMatchId('');
      setCurrentHalfGameId('');
      setCurrentEvents([]);
      setPage('HOME');
    }
    await refreshMatches();
    setStatus(`「${match.title}」と関連する半荘・局イベントを削除しました。`);
  }

  async function guardedOperation(operation: () => Promise<void>) {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await operation();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '操作を保存できませんでした。');
      throw cause;
    } finally {
      setBusy(false);
    }
  }

  async function saveMemo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setStatus('');
    try {
      await db.saveLocalMemo(memo);
      setStatus('確認用メモを端末に保存しました。');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '確認用メモを保存できませんでした。');
    }

  }

  async function refreshApp() {
    setError('');
    setStatus('');
    setUpdating(true);
    try {
      await updateApp();
      window.location.reload();
    } catch (cause) {
      console.error('Unable to update the application.', cause);
      setError('更新できませんでした。インターネット接続を確認して、もう一度お試しください。');
      setUpdating(false);
    }
  }

  if (page === 'SETUP') {
    return <GameSetup previousSetup={lastSetup} draft={draftSetup ?? undefined} playerRoster={playerRoster}
      onCancel={() => { setDraftSetup(null); setPage('HOME'); }}
      onStart={async (setup) => { setDraftSetup(setup); setPage('SEATS'); }} busy={busy} />;
  }

  if (page === 'SEATS' && draftSetup) {
    return <SeatSetup setup={draftSetup} busy={busy} onBack={() => setPage('SETUP')}
      onStart={(initialPlayerIds, dealerId) => startNewMatch({ ...draftSetup, initialPlayerIds, dealerId })} />;
  }

  if (page === 'RECORDS') {
    return <RecordsPage matches={matches} playerRoster={playerRoster} onBack={() => setPage('HOME')} onImported={refreshAfterImport} onDelete={deleteMatch} />;
  }

  if (page === 'NEXT_SEATS' && currentMatch && currentHalfGame?.status === 'SETTLED') {
    return <SeatSetup setup={{ title: currentMatch.title, rules: currentMatch.rules, players: currentMatch.players }}
      initialSeats={currentHalfGame.state.players.map((player) => player.id)}
      busy={busy} onBack={() => { setError(''); setPage('TABLE'); }} backLabel="精算結果へ戻る"
      onStart={async (order, dealerId) => {
        await guardedOperation(() => startNextHalf(order, dealerId));
        setPage('TABLE');
      }} />;
  }

  if (page === 'TABLE' && currentMatch && currentHalfGame?.status === 'SETTLED') {
    return <HalfGameResults
      match={currentMatch}
      halfGame={currentHalfGame}
      busy={busy}
      onNext={() => setPage('NEXT_SEATS')}
      onFinish={() => guardedOperation(finishCurrentMatch)}
      onBack={() => { setPage('HOME'); setError(''); setStatus(''); void refreshMatches(); }}
    />;
  }

  if (page === 'TABLE' && currentMatch && currentHalfGame) {
    return (
      <>
        <MahjongTable
          match={currentMatch}
          halfGameId={currentHalfGameId}
          events={currentEvents}
          onBack={() => { setPage('HOME'); setError(''); setStatus(''); void refreshMatches(); }}
          onAction={(action) => guardedOperation(() => commitAction(action))}
          onCorrection={(correction) => guardedOperation(() => commitCorrection(correction))}
          onRiichi={(playerId, cancel) => guardedOperation(() => commitRiichi(playerId, cancel))}
          onUndo={() => guardedOperation(undoLatestProgress)}
          onResume={() => guardedOperation(resumeRound)}
          onSettle={(kyotaku) => guardedOperation(() => settleCurrentHalfGame(kyotaku))}
          busy={busy}
        />
        {error && <div role="alert" className="fixed bottom-4 left-4 right-4 z-[60] mx-auto max-w-2xl rounded-xl bg-red-700 p-4 font-bold text-white shadow-xl">{error}</div>}
      </>
    );
  }

  return (
    <main className="mx-auto min-h-screen max-w-5xl px-4 py-6 sm:px-8 sm:py-12">
      <header className="mb-8">
        <p className="text-sm font-bold tracking-widest text-emerald-700">MAHJONG SCORE</p>
        <h1 className="mt-2 text-4xl font-black text-emerald-950 sm:text-5xl">にゃん雀スコア</h1>
        <p className="mt-3 text-lg text-slate-600">iPadで使う手入力式の麻雀点数管理アプリ</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <span className="text-sm font-semibold text-slate-600">バージョン: {appVersion}</span>
          <button type="button" disabled={loading || busy || updating} onClick={() => void refreshApp()}
            className="min-h-11 rounded-xl border border-emerald-800 bg-white px-4 font-bold text-emerald-900 disabled:opacity-50">
            {updating ? '更新を確認中…' : 'アプリを更新'}
          </button>
        </div>
      </header>

      {error && <p role="alert" className="mb-4 rounded-xl bg-red-50 p-4 font-bold text-red-800">{error}</p>}
      {status && <p role="status" className="mb-4 rounded-xl bg-emerald-50 p-4 font-bold text-emerald-900">{status}</p>}

      <section className="rounded-3xl bg-emerald-950 p-6 text-white shadow-sm sm:p-8">
        <p className="text-sm font-bold text-emerald-200">対局</p>
        <h2 className="mt-2 text-2xl font-bold">対局をはじめる</h2>
        <p className="mt-3 max-w-2xl leading-relaxed text-emerald-50">
          メンバーとルールを設定して対局を開始します。進行中の対局はこのブラウザーに保存され、再起動後も再開できます。
        </p>
        <button type="button" disabled={loading || busy} onClick={() => { setError(''); setDraftSetup(null); setPage('SETUP'); }}
          className="mt-5 min-h-14 rounded-xl bg-white px-6 text-lg font-black text-emerald-950 hover:bg-emerald-50 disabled:opacity-60">
          新しい対局を設定
        </button>
      </section>
      <button type="button" disabled={loading || busy} onClick={() => setPage('RECORDS')}
        className="mt-4 min-h-12 rounded-xl border border-emerald-800 bg-white px-5 font-bold text-emerald-900 disabled:opacity-50">
        対局履歴・戦績・バックアップ
      </button>

      <section className="mt-6">
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <p className="text-sm font-bold tracking-wider text-emerald-700">RESUME</p>
            <h2 className="text-2xl font-black text-slate-900">進行中の対局</h2>
          </div>
          <span className="text-sm text-slate-500">{loading ? '読み込み中…' : `${activeMatches.length}件`}</span>
        </div>
        {activeMatches.length === 0 ? (
          <div className="rounded-2xl bg-white p-5 text-slate-600 ring-1 ring-slate-200">進行中の対局はありません。</div>
        ) : (
          <div className="grid gap-3">
            {activeMatches.map((match) => (
              <article key={match.id} className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-xl font-black text-slate-900">{match.title}</h3>
                    <p className="mt-1 text-sm text-slate-600">
                      {match.rules.playerCount}人麻雀 ・ {match.players.map((player) => player.name).join('、')}
                    </p>
                  </div>
                  <span className="rounded-full bg-amber-100 px-3 py-1 text-sm font-bold text-amber-900">進行中</span>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  {match.halfGames.filter((halfGame) => halfGame.status === 'IN_PROGRESS').map((halfGame) => (
                    <button key={halfGame.id} type="button" onClick={() => void openTable(match, halfGame.id)}
                      className="min-h-12 rounded-xl bg-emerald-700 px-5 font-bold text-white hover:bg-emerald-800">
                      対局を再開 ・ 第{halfGame.number}半荘 {['東', '南', '西'][halfGame.state.roundWind]}{halfGame.state.roundNumber}局
                    </button>
                  ))}
                  {!match.halfGames.some((halfGame) => halfGame.status === 'IN_PROGRESS') && (
                    <button type="button" onClick={() => {
                      const settledHalf = match.halfGames.at(-1);
                      if (settledHalf) void openTable(match, settledHalf.id);
                    }} className="min-h-12 rounded-xl border border-emerald-700 px-5 font-bold text-emerald-900">
                      精算後の結果・次の操作
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <details className="mt-6 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
        <summary className="cursor-pointer font-bold text-slate-800">端末内保存の動作確認（開発用）</summary>
        <p className="mt-2 text-sm text-slate-600">このメモは対局データではありません。</p>
        <form className="mt-3 flex flex-col gap-2 sm:flex-row" onSubmit={(event) => void saveMemo(event)}>
          <input value={memo} onChange={(event) => setMemo(event.target.value)} maxLength={100}
            className="min-h-11 flex-1 rounded-xl border border-slate-300 px-3" aria-label="確認用メモ" />
          <button type="submit" className="min-h-11 rounded-xl bg-slate-800 px-4 font-bold text-white">メモを保存</button>
        </form>
      </details>

      {pendingSetup && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 sm:items-center sm:p-5">
          <section role="dialog" aria-modal="true" aria-labelledby="active-match-dialog-title"
            className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-7">
            <h2 id="active-match-dialog-title" className="text-2xl font-black">進行中の対局があります</h2>
            <p className="mt-2 text-slate-700">新しい対局の開始前に、各対局を現在点で精算して完了するか、削除して破棄してください。</p>
            <div className="mt-4 space-y-3">
              {activeMatches.map((match) => (
                <article key={match.id} className="rounded-xl border border-slate-200 p-4">
                  <h3 className="font-bold">{match.title}</h3>
                  {match.halfGames.find((halfGame) => halfGame.status === 'IN_PROGRESS') && (
                    <label className="mt-3 block text-sm font-bold">精算する供託本数
                      <input type="number" min="0" step="1"
                        value={pendingKyotaku[match.id] ?? match.halfGames.find((halfGame) => halfGame.status === 'IN_PROGRESS')!.state.kyotaku}
                        onChange={(event) => setPendingKyotaku((current) => ({ ...current, [match.id]: Number(event.target.value) }))}
                        className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 px-3" />
                    </label>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" disabled={busy} onClick={() => void resolveActiveMatch(match, 'FINISH')}
                      className="min-h-11 rounded-xl bg-emerald-700 px-4 font-bold text-white disabled:opacity-50">
                      現在点で精算して完了
                    </button>
                    <button type="button" disabled={busy} onClick={() => void resolveActiveMatch(match, 'DELETE')}
                      className="min-h-11 rounded-xl border border-red-300 bg-red-50 px-4 font-bold text-red-800 disabled:opacity-50">
                      削除して破棄
                    </button>
                  </div>
                </article>
              ))}
            </div>
            <button type="button" disabled={busy} onClick={() => { setPendingSetup(null); setDraftSetup(null); }}
              className="mt-5 min-h-12 w-full rounded-xl border border-slate-300 px-4 font-bold disabled:opacity-50">
              新規対局をキャンセル
            </button>
          </section>
        </div>
      )}
    </main>
  );
}
