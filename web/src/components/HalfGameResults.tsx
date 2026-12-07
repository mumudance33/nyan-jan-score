import { useState } from 'react';
import type { HalfGame, Match } from '../types/mahjong';
import { rollDice } from '../utils/dice';
import { chooseSeat, initialWindLabel } from '../utils/seatOrder';
import DiceDialog from './DiceDialog';

interface HalfGameResultsProps {
  match: Match;
  halfGame: HalfGame;
  busy: boolean;
  onNext: (playerOrder: string[], dealerPlayerId: string) => Promise<void>;
  onFinish: () => Promise<void>;
  onBack: () => void;
}

function points(value: number): string {
  return `${value > 0 ? '+' : ''}${new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 1 }).format(value)}`;
}

export default function HalfGameResults({ match, halfGame, busy, onNext, onFinish, onBack }: HalfGameResultsProps) {
  const result = halfGame.settlement;
  const [choosingNext, setChoosingNext] = useState(false);
  const [order, setOrder] = useState(halfGame.state.players.map((player) => player.id));
  const [dealerId, setDealerId] = useState(halfGame.state.players[halfGame.state.dealerIndex]?.id ?? '');
  const [pendingDice, setPendingDice] = useState<[number, number] | null>(null);
  const [error, setError] = useState('');

  if (!result) {
    return <main className="mx-auto max-w-3xl p-8"><p role="alert">精算結果が見つかりません。</p></main>;
  }

  function rotateOrder() {
    setOrder((current) => [...current.slice(1), current[0]]);
  }

  function resetOrder(next: string[]) {
    setOrder(next);
    if (!next.includes(dealerId)) setDealerId(next[0]);
  }

  function selectSeat(index: number, playerId: string) {
    const next = chooseSeat(order, index, playerId);
    resetOrder(next);
  }

  function rollForDealer() {
    setError('');
    try {
      setPendingDice(rollDice());
    } catch (cause) {
      setError(cause instanceof Error ? `サイコロを振れませんでした: ${cause.message}` : 'サイコロを振れませんでした。');
    }
  }

  function confirmDealerRoll() {
    if (!pendingDice || order.length === 0) return;
    const count = pendingDice[0] + pendingDice[1];
    setDealerId(order[(count - 1) % order.length]);
    setPendingDice(null);
  }

  async function startNext() {
    setError('');
    try {
      await onNext(order, dealerId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '次の半荘を開始できませんでした。');
    }
  }

  async function finishMatch() {
    setError('');
    try {
      await onFinish();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '対局を終了できませんでした。');
    }
  }

  return (
    <main className="mx-auto min-h-screen max-w-5xl px-4 py-6 sm:px-8 sm:py-10">
      <header className="mb-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-bold tracking-widest text-emerald-700">SETTLEMENT</p>
            <h1 className="mt-1 text-3xl font-black text-emerald-950">{match.title} ・ 第{halfGame.number}半荘 精算結果</h1>
          </div>
          <button type="button" onClick={onBack} className="min-h-11 rounded-xl border border-slate-300 bg-white px-4 font-bold">トップ</button>
        </div>
      </header>
      <section className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left">
            <thead className="bg-emerald-950 text-sm text-white">
              <tr><th className="p-3">順位・名前</th><th className="p-3">最終持ち点</th><th className="p-3">点棒差＋オカ</th><th className="p-3">ウマ</th><th className="p-3">端数調整</th><th className="p-3">合計</th></tr>
            </thead>
            <tbody>
              {result.results.map((player) => (
                <tr key={player.playerId} className="border-t border-slate-100">
                  <th className="p-3">{player.rank}位 {player.name}</th>
                  <td className="p-3 tabular-nums">{new Intl.NumberFormat('ja-JP').format(player.finalScore)}</td>
                  <td className={`p-3 font-bold tabular-nums ${player.scoreDiffPoints + player.okaPoints < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                    {points(player.scoreDiffPoints + player.okaPoints)}
                  </td>
                  <td className={`p-3 tabular-nums ${player.umaPoints < 0 ? 'text-red-700' : 'text-emerald-700'}`}>ウマ{points(player.umaPoints)}pt</td>
                  <td className="p-3 tabular-nums">{points(player.roundingAdjustment)}pt</td>
                  <td className={`p-3 text-lg font-black tabular-nums ${player.totalPoints < 0 ? 'text-red-700' : 'text-emerald-700'}`}>{points(player.totalPoints)}pt</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t border-slate-100 p-3 text-sm text-slate-600">精算後の供託: {result.remainingKyotaku}本</p>
      </section>

      {match.status === 'IN_PROGRESS' && (
        <section className="mt-6 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          {!choosingNext ? (
            <div className="flex flex-col gap-3 sm:flex-row">
              <button type="button" disabled={busy} onClick={() => setChoosingNext(true)}
                className="min-h-12 rounded-xl bg-emerald-700 px-5 font-bold text-white disabled:opacity-50">次の半荘へ</button>
              <button type="button" disabled={busy} onClick={() => void finishMatch()}
                className="min-h-12 rounded-xl border border-slate-300 px-5 font-bold disabled:opacity-50">この対局を終了</button>
            </div>
          ) : (
            <div className="space-y-4">
              <h2 className="text-xl font-black">次の半荘の席順・起家</h2>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => resetOrder(halfGame.state.players.map((player) => player.id))}
                  className="min-h-11 rounded-xl border px-4 font-bold">同じ席順</button>
                <button type="button" onClick={rotateOrder} className="min-h-11 rounded-xl border px-4 font-bold">全員を1席回す</button>
                <button type="button" onClick={() => resetOrder(match.players.filter((player) => order.includes(player.id)).map((player) => player.id))}
                  className="min-h-11 rounded-xl border px-4 font-bold">登録順に戻す</button>
              </div>
              <p className="text-sm text-slate-600">席ごとに名前をタップすると、参加中の人とは席を交換し、待機中の人とは交代します。席風は選んだ起家に合わせて表示します。</p>
              <div className="space-y-2">
                <button type="button" disabled={busy || order.length === 0} onClick={rollForDealer}
                  className="min-h-11 rounded-xl border border-emerald-700 px-4 font-bold text-emerald-800 disabled:opacity-50">🎲 サイコロで起家を決める</button>
                <p className="text-sm text-slate-600">出目の合計を席1から数え、OKで起家に設定します。</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {order.map((playerId, index) => (
                  <fieldset key={index} className="rounded-xl border border-slate-200 p-3">
                    <legend className="font-bold">席{index + 1}（{initialWindLabel(index, order.indexOf(dealerId), order.length)}）</legend>
                    <div className="grid grid-cols-2 gap-2">
                      {match.players.map((player) => (
                        <button key={player.id} type="button" disabled={busy} aria-pressed={playerId === player.id}
                          onClick={() => selectSeat(index, player.id)}
                          className={`min-h-11 rounded-xl border px-3 font-bold disabled:opacity-50 ${playerId === player.id ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-300 bg-white'}`}>
                          {player.name}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                ))}
              </div>
              <fieldset>
                <legend className="font-bold">起家（東家）</legend>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {order.map((id) => (
                    <button key={id} type="button" disabled={busy} aria-pressed={dealerId === id}
                      onClick={() => setDealerId(id)}
                      className={`min-h-11 rounded-xl border px-3 font-bold disabled:opacity-50 ${dealerId === id ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-300 bg-white'}`}>
                      {match.players.find((player) => player.id === id)?.name}
                    </button>
                  ))}
                </div>
              </fieldset>
              {error && <p role="alert" className="rounded-xl bg-red-50 p-3 font-bold text-red-800">{error}</p>}
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy || new Set(order).size !== match.rules.playerCount}
                  onClick={() => void startNext()} className="min-h-12 rounded-xl bg-emerald-700 px-5 font-bold text-white disabled:opacity-50">初期持ち点で開始</button>
                <button type="button" onClick={() => setChoosingNext(false)} className="min-h-12 rounded-xl border px-5 font-bold">戻る</button>
              </div>
            </div>
          )}
          {error && !choosingNext && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 font-bold text-red-800">{error}</p>}
        </section>
      )}
      {choosingNext && pendingDice && (
        <DiceDialog result={pendingDice} onConfirm={confirmDealerRoll} onCancel={() => setPendingDice(null)} />
      )}
    </main>
  );
}
