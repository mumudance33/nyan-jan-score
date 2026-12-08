import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ManualCorrection, Match, RoundAction, RoundEvent, RoundState, WinHandValue } from '../types/mahjong';
import { getCurrentSeatLabel, calculateRuleWinPayment, applyRoundAction } from '../utils/mahjongEngine';
import { COMMON_FU_VALUES, OTHER_FU_VALUES, LIMITS, handOptions } from '../utils/winOptions';
import { filterHistory, historyDetails, type HistoryFilter } from '../utils/roundHistory';
import CenterTable from './CenterTable';
import { centerSeat } from '../utils/centerSeats';

interface MahjongTableProps {
  match: Match;
  halfGameId: string;
  events: RoundEvent[];
  onBack: () => void;
  onAction: (action: RoundAction) => Promise<void>;
  onCorrection: (correction: ManualCorrection) => Promise<void>;
  onRiichi: (playerId: string, cancel: boolean) => Promise<void>;
  centerMode: boolean;
  onCenterModeChange: (center: boolean) => void;
  onUndo: () => Promise<void>;
  onResume: () => Promise<void>;
  onSettle: (remainingKyotaku: number) => Promise<void>;
  busy: boolean;
}

type DialogMode = 'WIN' | 'WIN_METHOD' | 'DRAW' | 'ABORTIVE_DRAW' | 'CHONBO' | null;
type ActionStep = 'DETAILS' | 'RIICHI' | 'PREVIEW';

const WINDS = ['東', '南', '西', '北'];
const YAKUMAN_OPTIONS = LIMITS.filter((option) => option.value.limit === 'YAKUMAN');
const MAIN_LIMIT_OPTIONS = LIMITS.filter((option) => option.value.limit !== 'YAKUMAN' || !option.value.yakumanMultiplier);
function Modal({ title, children, onClose, winLayout = false, centerWin = false, centerHorizontalWin = false, rotation = 0 }: { title: string; children: ReactNode; onClose: () => void; winLayout?: boolean; centerWin?: boolean; centerHorizontalWin?: boolean; rotation?: number }) {
  return (
    <div className={`fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 sm:items-center sm:p-5 ${rotation ? 'rotated-modal-overlay' : ''}`} role="presentation">
      <section role="dialog" aria-modal="true" aria-label={title}
        style={rotation ? { transform: `translate(-50%, -50%) rotate(${rotation}deg)` } : undefined}
        className={`max-h-[94dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-white p-5 text-slate-900 shadow-2xl sm:rounded-3xl sm:p-7 ${winLayout ? 'win-dialog' : ''} ${centerWin ? 'win-dialog-center' : ''} ${centerHorizontalWin ? 'win-dialog-center-horizontal' : ''} ${rotation ? `rotated-modal ${rotation === 180 ? 'rotated-modal-half' : 'rotated-modal-quarter'}` : ''}`}>
        {!centerWin && <div className={`mb-5 flex items-center justify-between gap-4 ${winLayout ? 'win-dialog-header' : ''}`}>
          <h2 className="text-2xl font-black text-slate-900">{title}</h2>
          <button type="button" onClick={onClose} className="min-h-11 rounded-xl border border-slate-300 px-4 font-bold">閉じる</button>
        </div>}
        {children}
      </section>
    </div>
  );
}

function formattedScore(score: number): string {
  return new Intl.NumberFormat('ja-JP').format(score);
}

function roundLabel(state: RoundState): string {
  return `${WINDS[state.roundWind]}${state.roundNumber}局`;
}

export default function MahjongTable({
  match,
  halfGameId,
  events,
  onBack,
  onAction,
  onCorrection,
  onRiichi,
  centerMode,
  onCenterModeChange,
  onUndo,
  onResume,
  onSettle,
  busy,
}: MahjongTableProps) {
  const halfGame = match.halfGames.find((candidate) => candidate.id === halfGameId);
  const state = halfGame?.state;
  const [dialog, setDialog] = useState<DialogMode>(null);
  const [step, setStep] = useState<ActionStep>('DETAILS');
  const [method, setMethod] = useState<'RON' | 'TSUMO'>('RON');
  const [winnerIds, setWinnerIds] = useState<string[]>([]);
  const [loserId, setLoserId] = useState('');
  const [winnerValues, setWinnerValues] = useState<Record<string, string>>({});
  const [otherHanByWinner, setOtherHanByWinner] = useState<Record<string, number>>({});
  const [yakumanOpenByWinner, setYakumanOpenByWinner] = useState<Record<string, boolean>>({});
  const [scoreWinnerId, setScoreWinnerId] = useState('');
  const [riichiIds, setRiichiIds] = useState<string[]>([]);
  const [tenpaiIds, setTenpaiIds] = useState<string[]>([]);
  const [abortiveReason, setAbortiveReason] = useState<'KYUUSHU_KYUUHAI' | 'FOUR_WINDS' | 'FOUR_RIICHI' | 'FOUR_KANS'>('KYUUSHU_KYUUHAI');
  const [chonboId, setChonboId] = useState('');
  const [dialogError, setDialogError] = useState('');
  const [actionError, setActionError] = useState('');
  const [showSettlement, setShowSettlement] = useState(false);
  const [settlementKyotaku, setSettlementKyotaku] = useState(state?.kyotaku ?? 0);
  const [wakeLockWarning, setWakeLockWarning] = useState('');
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('ALL');
  const [showPositionCorrection, setShowPositionCorrection] = useState(false);
  const [draftDealer, setDraftDealer] = useState(0);
  const [draftWind, setDraftWind] = useState<RoundState['roundWind']>(0);
  const [draftRound, setDraftRound] = useState(1);
  const [positionError, setPositionError] = useState('');
  const [centerSettings, setCenterSettings] = useState(false);
  const [centerWinner, setCenterWinner] = useState('');
  const [dialogRotation, setDialogRotation] = useState(0);
  const [multipleRon, setMultipleRon] = useState(false);
  const [preview, setPreview] = useState<{ action: RoundAction; event: RoundEvent } | null>(null);

  useEffect(() => {
    setHistoryFilter('ALL');
  }, [halfGameId]);

  useEffect(() => {
    if (!('wakeLock' in navigator)) {
      setWakeLockWarning('このブラウザーは画面常時点灯に対応していません。対局中は必要に応じて画面を確認してください。');
      return;
    }

    let active = true;
    let sentinel: WakeLockSentinel | undefined;
    const requestWakeLock = async () => {
      if (!active || document.visibilityState !== 'visible' || sentinel) return;
      try {
        const requested = await navigator.wakeLock.request('screen');
        if (!active) {
          await requested.release();
          return;
        }
        sentinel = requested;
        setWakeLockWarning('');
        requested.addEventListener('release', () => {
          sentinel = undefined;
          if (active && document.visibilityState === 'visible') {
            setWakeLockWarning('画面常時点灯を維持できません。画面が消灯する場合は再度アプリを開いてください。');
          }
        }, { once: true });
      } catch (error) {
        if (active) {
          console.warn('Screen Wake Lock could not be acquired.', error);
          setWakeLockWarning('画面常時点灯を有効にできませんでした。対局中は必要に応じて画面を確認してください。');
        }
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') void requestWakeLock();
    };

    void requestWakeLock();
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (sentinel) {
        void sentinel.release().catch((error: unknown) => {
          console.warn('Screen Wake Lock could not be released.', error);
        });
      }
    };
  }, []);

  const topScore = state ? Math.max(...state.players.map((player) => player.score)) : 0;
  const rankedPlayers = useMemo(() => {
    if (!state) return [];
    return [...state.players].sort((a, b) => (
      b.score - a.score
      || (state.players.indexOf(a) - state.dealerIndex + state.playerCount) % state.playerCount
      - (state.players.indexOf(b) - state.dealerIndex + state.playerCount) % state.playerCount
    ));
  }, [state]);
  const latestProgressEvent = useMemo(() => {
    const undoneIds = new Set(events.flatMap((event) => event.undoOf ? [event.undoOf] : []));
    return [...events].reverse().find((event) => (
      ['WIN', 'DRAW', 'ABORTIVE_DRAW', 'CHONBO'].includes(event.type) && !undoneIds.has(event.id)
    ));
  }, [events]);
  const visibleHistory = useMemo(() => filterHistory(events, halfGameId, historyFilter), [events, halfGameId, historyFilter]);
  const undoneHistoryIds = useMemo(() => new Set(events.flatMap((event) => event.undoOf ? [event.undoOf] : [])), [events]);
  const centerWinHistory = useMemo(
    () => filterHistory(events, halfGameId, 'WIN').filter((event) => !undoneHistoryIds.has(event.id)),
    [events, halfGameId, undoneHistoryIds],
  );
  const firstHalfEvent = useMemo(
    () => events.filter((event) => event.halfGameId === halfGameId)
      .reduce<RoundEvent | undefined>((first, event) => !first || event.occurredAt < first.occurredAt ? event : first, undefined),
    [events, halfGameId],
  );

  if (!halfGame || !state) {
    return (
      <main className="mx-auto max-w-3xl p-8">
        <p role="alert" className="rounded-xl bg-red-50 p-4 font-bold text-red-800">指定された半荘が見つかりません。</p>
        <button type="button" onClick={onBack} className="mt-4 rounded-xl border px-4 py-3 font-bold">トップへ戻る</button>
      </main>
    );
  }

  const roundIsLocked = halfGame.status !== 'IN_PROGRESS' || match.status !== 'IN_PROGRESS' || state.ended;
  const correctionIsLocked = halfGame.status !== 'IN_PROGRESS' || match.status !== 'IN_PROGRESS';
  const initialState = firstHalfEvent?.before ?? state;
  const initialDealerId = initialState.players[initialState.dealerIndex].id;
  const centerFlow = centerMode && !centerSettings;
  const isThreePlayer = state.playerCount === 3;
  const availableAbortiveReasons = isThreePlayer
    ? [{ value: 'KYUUSHU_KYUUHAI' as const, label: '九種九牌' }, { value: 'FOUR_KANS' as const, label: '四槓散了' }]
    : [
      { value: 'KYUUSHU_KYUUHAI' as const, label: '九種九牌' },
      { value: 'FOUR_WINDS' as const, label: '四風連打' },
      { value: 'FOUR_RIICHI' as const, label: '四家立直' },
      { value: 'FOUR_KANS' as const, label: '四槓散了' },
    ];

  function openDialog(mode: Exclude<DialogMode, null>, winMethod?: 'RON' | 'TSUMO') {
    setDialog(mode);
    if (winMethod) setMethod(winMethod);
    setStep('DETAILS');
    setWinnerIds([]);
    setLoserId('');
    setWinnerValues({});
    setOtherHanByWinner({});
    setYakumanOpenByWinner({});
    setScoreWinnerId('');
    setRiichiIds([]);
    setTenpaiIds([]);
    setChonboId(state?.players[0]?.id ?? '');
    setAbortiveReason('KYUUSHU_KYUUHAI');
    setDialogError('');
    setActionError('');
    setCenterWinner('');
    setDialogRotation(0);
    setMultipleRon(false);
    setPreview(null);
  }

  function openCenterWin(id: string, angle: number) {
    openDialog('WIN_METHOD');
    setCenterWinner(id);
    setDialogRotation(angle);
    setWinnerIds([id]);
    setScoreWinnerId(id);
  }

  function closeDialog() {
    if (busy) return;
    setDialog(null);
    setDialogError('');
  }

  async function commitAction(action: RoundAction) {
    setDialogError('');
    try {
      await onAction(action);
      setDialog(null);
      setActionError('');
    } catch (error) {
      setDialogError(error instanceof Error ? error.message : '局の記録に失敗しました。');
    }
  }

  async function commitCorrection(scores?: Record<string, number>, honba?: number, kyotaku?: number) {
    setActionError('');
    try {
      await onCorrection({ scores, honba, kyotaku });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '補正を保存できませんでした。');
    }
  }

  function setSelectedId(current: string[], id: string, checked: boolean): string[] {
    return checked ? [...current, id] : current.filter((value) => value !== id);
  }

  function selectedValue(id: string): WinHandValue | undefined {
    const selected = winnerValues[id];
    if (!selected) return undefined;
    const options = handOptions(method);
    return options.find((option) => `${option.label}` === selected)?.value;
  }

  function focusWinner(id: string) {
    setScoreWinnerId(id);
    if (centerWinner && state) {
      const index = state.players.findIndex((player) => player.id === id);
      if (index >= 0) setDialogRotation(centerSeat(state.playerCount, index).rotation);
    }
  }

  function handleTripleRon(): boolean {
    return method === 'RON' && state?.playerCount === 4 && winnerIds.length === 3;
  }

  function makeWinAction(): RoundAction {
    return {
      type: 'WIN',
      method,
      winners: winnerIds.map((playerId) => ({
        playerId,
        value: handleTripleRon() ? { kind: 'LIMIT', limit: 'MANGAN' } : selectedValue(playerId)!,
      })),
      ...(method === 'RON' ? { loserId } : {}),
      riichiPlayerIds: handleTripleRon() ? [] : riichiIds,
    };
  }

  function showActionPreview(action: RoundAction) {
    if (!state) return;
    setDialogError('');
    try {
      const { event } = applyRoundAction(state, match.rules, action, {
        id: 'preview', matchId: match.id, halfGameId,
      });
      setPreview({ action, event });
      setStep('PREVIEW');
    } catch (error) {
      setDialogError(error instanceof Error ? error.message : '点数を確認できませんでした。');
    }
  }

  function renderPreview() {
    if (!preview) return null;
    return (
      <div className="space-y-4">
        {preview.event.action?.type === 'ABORTIVE_DRAW' && <p className="font-bold">トリロンは途中流局になります。</p>}
        <div className="grid gap-2 sm:grid-cols-2">
          {state!.players.map((player) => {
            const delta = preview.event.scoreDeltas[player.id];
            const after = preview.event.after.players.find((candidate) => candidate.id === player.id)!;
            return <div key={player.id} className="rounded-xl border border-slate-200 p-3">
              <p className="font-bold">{player.name}</p>
              <p className={`text-xl font-black tabular-nums ${delta < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                {delta > 0 ? '+' : delta < 0 ? '−' : ''}{formattedScore(Math.abs(delta))}点
              </p>
              <p className="text-sm text-slate-600">{formattedScore(player.score)} → {formattedScore(after.score)}点</p>
            </div>;
          })}
        </div>
        {dialogError && <p role="alert" className="rounded-xl bg-red-50 p-3 font-bold text-red-800">{dialogError}</p>}
        <div className="flex justify-between gap-2">
          <button type="button" disabled={busy} onClick={() => { setStep('DETAILS'); setDialogError(''); }} className={secondaryButtonClass}>戻る</button>
          <button type="button" disabled={busy} onClick={() => void commitAction(preview.action)} className={submitButtonClass}>
            {busy ? '保存中…' : '確定して局を進める'}
          </button>
        </div>
      </div>
    );
  }

  async function handleTableOperation(operation: () => Promise<void>) {
    setActionError('');
    try {
      await operation();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '操作を保存できませんでした。');
    }
  }

  async function confirmSettlement() {
    const count = Number(settlementKyotaku);
    if (!Number.isSafeInteger(count) || count < 0) {
      setActionError('供託本数は0以上の整数で入力してください。');
      return;
    }
    try {
      await onSettle(count);
      setShowSettlement(false);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '精算できませんでした。');
    }
  }

  async function savePositionCorrection() {
    if (!state) return;
    const correction: ManualCorrection = {};
    if (draftDealer !== state.dealerIndex) correction.dealerIndex = draftDealer;
    if (draftWind !== state.roundWind) correction.roundWind = draftWind;
    if (draftRound !== state.roundNumber) correction.roundNumber = draftRound;
    if (Object.keys(correction).length === 0) {
      setShowPositionCorrection(false);
      return;
    }
    setPositionError('');
    try {
      await onCorrection(correction);
      setShowPositionCorrection(false);
    } catch (error) {
      setPositionError(error instanceof Error ? error.message : '親・局の修正を保存できませんでした。');
    }
  }

  const submitButtonClass = 'min-h-12 rounded-xl bg-emerald-700 px-5 font-bold text-white disabled:opacity-50';
  const secondaryButtonClass = 'min-h-12 rounded-xl border border-slate-300 bg-white px-5 font-bold disabled:opacity-50';
  const inlineWinActions = Boolean(centerWinner) && (dialogRotation === 0 || dialogRotation === 180) && !handleTripleRon() && winnerIds.length > 0;
  const renderWinActions = () => (
    <div className="win-actions flex justify-end gap-2">
      {centerFlow && !handleTripleRon() && <button type="button" onClick={() => setStep('RIICHI')} className={secondaryButtonClass}>リーチ棒修正</button>}
      <button type="button" onClick={closeDialog} className={secondaryButtonClass}>キャンセル</button>
      <button type="button" disabled={winnerIds.length === 0 || winnerIds.length > (method === 'RON' && state.playerCount === 4 ? 3 : 2)
        || (Boolean(centerWinner) && multipleRon && winnerIds.length < 2)
        || (!handleTripleRon() && winnerIds.some((id) => !selectedValue(id))) || (method === 'RON' && (!loserId || winnerIds.includes(loserId))) || busy}
        onClick={() => {
          setDialogError('');
          if (centerFlow) {
            showActionPreview(makeWinAction());
          } else if (handleTripleRon()) {
            void commitAction(makeWinAction());
          } else {
            setStep('RIICHI');
          }
        }} className={`${submitButtonClass} win-next-button`}>{!centerFlow && handleTripleRon() ? 'トリロンとして確定' : '次へ'}</button>
    </div>
  );

  return (
    <main className={centerMode && !centerSettings ? 'center-main' : 'mx-auto min-h-screen max-w-7xl px-3 py-4 sm:px-6 sm:py-7'}>
      {centerMode && !centerSettings && <CenterTable state={state} rankedPlayers={rankedPlayers} initialDealerId={initialDealerId} winEvents={centerWinHistory} busy={busy} locked={roundIsLocked} correctionLocked={correctionIsLocked}
        onWin={openCenterWin} onRiichi={onRiichi} onCorrection={onCorrection} onDraw={() => openDialog('DRAW')} onSettings={() => setCenterSettings(true)} />}
      <div hidden={centerMode && !centerSettings}>
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button type="button" onClick={onBack} className={secondaryButtonClass}>トップ</button>
          <button type="button" onClick={() => { onCenterModeChange(!centerMode); setCenterSettings(false); }} className={secondaryButtonClass}>
            {centerMode ? '通常表示に切り替え' : '卓中央表示に切り替え'}
          </button>
          {centerMode && <button type="button" onClick={() => setCenterSettings(false)} className={secondaryButtonClass}>卓中央へ戻る</button>}
          <div>
            <p className="text-xs font-bold tracking-widest text-emerald-700">MAHJONG TABLE</p>
            <h1 className="text-xl font-black text-emerald-950 sm:text-2xl">{match.title} ・ 第{halfGame.number}半荘</h1>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-emerald-950 px-4 py-2 text-center text-white">
            <p className="text-xs font-bold text-emerald-200">現在局</p>
            <p className="text-xl font-black">{roundLabel(state)}</p>
          </div>
          <div className="rounded-xl bg-white px-4 py-2 text-center ring-1 ring-slate-200">
            <p className="text-xs font-bold text-slate-500">本場 / 供託</p>
            <p className="text-xl font-black">{state.honba} / {state.kyotaku}本（{formattedScore(state.kyotaku * 1_000)}点）</p>
          </div>
        </div>
      </header>

      {state.ended && (
        <section className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950" role="status">
          <p className="font-black">この半荘は終了条件に達しました（{state.endReason}）。</p>
          <p className="mt-1 text-sm">供託本数を確認して精算するか、精算をキャンセルして対局を続けられます。</p>
        </section>
      )}
      {wakeLockWarning && (
        <p role="status" className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-semibold text-amber-950">
          {wakeLockWarning}
        </p>
      )}
      {actionError && <p role="alert" className="mb-4 rounded-xl bg-red-50 p-3 font-bold text-red-800">{actionError}</p>}

      <section className={`grid gap-3 ${state.playerCount === 4 ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'}`}>
        {state.players.map((player) => {
          const rank = rankedPlayers.findIndex((candidate) => candidate.id === player.id) + 1;
          const nextRank = rank > 1 ? rankedPlayers[rank - 2] : undefined;
          const seat = getCurrentSeatLabel(state, player.id);
          const dealer = player.id === state.players[state.dealerIndex].id;
          return (
            <article key={player.id} className={`rounded-3xl bg-white p-4 text-slate-900 shadow-sm sm:p-5 ${dealer ? 'ring-[3px] ring-[#FFC107]' : 'ring-1 ring-slate-200'}`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-bold text-slate-500">
                    {seat} ・ {rank}位 {dealer && <span className="ml-1 rounded bg-amber-300 px-2 py-0.5 text-amber-950">親</span>}
                  </p>
                  <h2 className="mt-1 text-xl font-black">{player.name}</h2>
                </div>
                <div className="text-right">
                  <p className={`text-3xl font-black tabular-nums sm:text-4xl ${player.score < 0 ? 'text-red-500' : ''}`}>{formattedScore(player.score)}</p>
                  <p className="text-xs font-semibold text-slate-500">
                    {nextRank ? `次位まで ${formattedScore(nextRank.score - player.score)}点` : `トップと ${formattedScore(topScore - player.score)}点差`}
                  </p>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-4 gap-2">
                {[100, -100, 1_000, -1_000].map((delta) => (
                  <button key={delta} type="button" disabled={correctionIsLocked || busy}
                    onClick={() => void commitCorrection({ [player.id]: delta })}
                    className="min-h-11 rounded-xl bg-slate-100 font-black text-slate-800 hover:bg-slate-200 disabled:opacity-40">
                    {delta > 0 ? '+' : '−'}{formattedScore(Math.abs(delta))}
                  </button>
                ))}
              </div>
            </article>
          );
        })}
      </section>

      <section className="mt-4 grid gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        <div>
          <h2 className="font-bold text-slate-900">親・局・本場・供託の補正</h2>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" disabled={roundIsLocked || busy} onClick={() => {
              setDraftDealer(state.dealerIndex);
              setDraftWind(state.roundWind);
              setDraftRound(state.roundNumber);
              setPositionError('');
              setShowPositionCorrection(true);
            }} className={`${secondaryButtonClass} min-h-10 px-3 text-sm`}>親・局を修正</button>
            {([
              { label: '本場 −', correction: { honba: -1 }, disabled: state.honba === 0 },
              { label: '本場 ＋', correction: { honba: 1 }, disabled: false },
              { label: '供託 −', correction: { kyotaku: -1 }, disabled: state.kyotaku === 0 },
              { label: '供託 ＋', correction: { kyotaku: 1 }, disabled: false },
            ] as { label: string; correction: { honba?: number; kyotaku?: number }; disabled: boolean }[]).map(({ label, correction, disabled }) => (
              <button key={label} type="button" disabled={correctionIsLocked || busy || disabled}
                onClick={() => void commitCorrection(undefined, correction.honba, correction.kyotaku)}
                className={`${secondaryButtonClass} min-h-10 px-3 text-sm`}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-3 auto-rows-[44px] gap-2 sm:grid-cols-5">
          <button type="button" disabled={roundIsLocked || busy} onClick={() => openDialog('WIN', 'RON')} className={`${submitButtonClass} row-span-2 px-2 text-xl`}>ロン</button>
          <button type="button" disabled={roundIsLocked || busy} onClick={() => openDialog('WIN', 'TSUMO')} className={`${submitButtonClass} row-span-2 px-2 text-xl`}>ツモ</button>
          <button type="button" disabled={roundIsLocked || busy} onClick={() => openDialog('DRAW')} className={`${secondaryButtonClass} row-span-2 px-2 text-xl`}>流局</button>
          <button type="button" disabled={roundIsLocked || busy} onClick={() => openDialog('ABORTIVE_DRAW')} className={`${secondaryButtonClass} min-h-0 px-2`}>途中流局</button>
          <button type="button" disabled={roundIsLocked || busy} onClick={() => openDialog('CHONBO')} className={`${secondaryButtonClass} min-h-0 px-2`}>チョンボ</button>
          <button type="button" disabled={correctionIsLocked || busy} onClick={() => {
            setSettlementKyotaku(state.kyotaku);
            setShowSettlement(true);
          }} className="rounded-xl border border-emerald-700 px-2 font-bold text-emerald-800 disabled:opacity-50">精算する</button>
          <button type="button" disabled={!latestProgressEvent || busy || match.status !== 'IN_PROGRESS' || halfGame.status !== 'IN_PROGRESS'}
            onClick={() => void handleTableOperation(onUndo)} className="rounded-xl border border-amber-400 bg-amber-50 px-2 font-bold text-amber-900 disabled:opacity-40">
            1手戻す
          </button>
        </div>
      </section>

      {showPositionCorrection && (
        <Modal title="親・局を修正" onClose={() => { if (!busy) setShowPositionCorrection(false); }}>
          <div className="space-y-4">
            <p className="text-sm text-slate-600">親と局をそれぞれ選択します。持ち点・本場・供託は変更しません。</p>
            <fieldset>
              <legend className="font-bold">親</legend>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {state.players.map((player, index) => (
                  <button type="button" key={player.id} disabled={busy} aria-pressed={draftDealer === index}
                    onClick={() => setDraftDealer(index)}
                    className={`min-h-12 rounded-xl border px-3 font-bold ${draftDealer === index ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-300'}`}>
                    {player.name}
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="font-bold">場風</legend>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {([0, 1, 2] as const).map((wind) => (
                  <button type="button" key={wind} disabled={busy} aria-pressed={draftWind === wind}
                    onClick={() => setDraftWind(wind)}
                    className={`min-h-12 rounded-xl border px-3 font-bold ${draftWind === wind ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-300'}`}>{WINDS[wind]}場</button>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="font-bold">局番号</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {Array.from({ length: state.playerCount }, (_, index) => index + 1).map((number) => (
                  <button type="button" key={number} disabled={busy} aria-pressed={draftRound === number}
                    onClick={() => setDraftRound(number)}
                    className={`min-h-12 min-w-16 rounded-xl border px-3 font-bold ${draftRound === number ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-300'}`}>{number}局</button>
                ))}
              </div>
            </fieldset>
            {positionError && <p role="alert" className="rounded-xl bg-red-50 p-3 font-bold text-red-800">{positionError}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" disabled={busy} onClick={() => setShowPositionCorrection(false)} className={secondaryButtonClass}>キャンセル</button>
              <button type="button" disabled={busy} onClick={() => void savePositionCorrection()} className={submitButtonClass}>修正を保存</button>
            </div>
          </div>
        </Modal>
      )}

      <section className="mt-4 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        <h2 className="font-bold">直近の記録（第{halfGame.number}半荘）</h2>
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="記録の絞り込み">
          {([{ value: 'ALL', label: 'すべて' }, { value: 'WIN', label: 'アガリ' },
            { value: 'MANUAL_CORRECTION', label: '手動補正' }] as const).map(({ value, label }) => (
            <button key={value} type="button" aria-pressed={historyFilter === value}
              onClick={() => setHistoryFilter(value)}
              className={`min-h-10 rounded-lg border px-3 font-bold ${historyFilter === value ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-300'}`}>
              {label}
            </button>
          ))}
        </div>
        {visibleHistory.length === 0
          ? <p className="mt-2 text-sm text-slate-500">該当する記録はありません。</p>
          : <ol className="mt-3 max-h-96 space-y-2 overflow-y-auto" tabIndex={0} aria-label="この半荘の記録">
            {visibleHistory.map((event) => {
              const { title, details } = historyDetails(event);
              const undone = undoneHistoryIds.has(event.id);
              return <li key={event.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                <div className="flex flex-wrap justify-between gap-2">
                  <strong>{title}{undone ? '（取り消し済み）' : ''}</strong>
                  <time dateTime={event.occurredAt} className="text-slate-500">{new Date(event.occurredAt).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })}</time>
                </div>
                {details.map((detail, index) => <p key={index} className="mt-1 text-slate-700">{detail}</p>)}
              </li>;
            })}
          </ol>}
      </section>

      </div>
      {dialog === 'WIN_METHOD' && (
        <Modal title="アガリ方法" onClose={closeDialog} rotation={dialogRotation}>
          <p className="mb-4 font-bold">{state.players.find((player) => player.id === centerWinner)?.name}のアガリ</p>
          <div className="grid grid-cols-2 gap-3">
            {(['RON', 'TSUMO'] as const).map((value) => (
              <button key={value} type="button" className={submitButtonClass} onClick={() => { setMethod(value); setDialog('WIN'); }}>
                {value === 'RON' ? 'ロン' : 'ツモ'}
              </button>
            ))}
          </div>
        </Modal>
      )}
      {dialog === 'WIN' && (
        <Modal title={step === 'DETAILS' ? `${method === 'RON' ? 'ロン' : 'ツモ'}を入力` : step === 'RIICHI' ? 'この局のリーチは？' : '点数の確認'} onClose={closeDialog} winLayout={step === 'DETAILS'} centerWin={step === 'DETAILS' && Boolean(centerWinner)} centerHorizontalWin={Boolean(centerWinner) && (dialogRotation === 0 || dialogRotation === 180)} rotation={dialogRotation}>
          {step === 'DETAILS' ? (
            <div className="win-details">
              <div className="win-players">
              <fieldset>
                <legend className="font-bold">{centerWinner ? `アガリ者：${state.players.find((player) => player.id === centerWinner)?.name}` : 'アガリ者'}</legend>
                {!centerWinner && <div className="win-player-options mt-2 grid gap-2 sm:grid-cols-2">
                  {state.players.map((player) => (
                    <label key={player.id} className="flex min-h-12 items-center gap-3 rounded-xl border border-slate-200 px-3">
                      <input type={method === 'TSUMO' ? 'radio' : 'checkbox'} name="winner"
                        disabled={Boolean(centerWinner) && (player.id === centerWinner || method === 'TSUMO')}
                        checked={winnerIds.includes(player.id)}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          if (checked && player.id === loserId) setLoserId('');
                          if (checked) focusWinner(player.id);
                          setWinnerIds((current) => method === 'TSUMO'
                            ? checked ? [player.id] : []
                            : setSelectedId(current, player.id, checked));
                        }} />
                      <span className="font-semibold">{player.name}{player.id === state.players[state.dealerIndex].id ? '（親）' : ''}</span>
                    </label>
                  ))}
                </div>}
              </fieldset>
              {method === 'RON' && (
                <fieldset>
                  <legend className="font-bold">放銃者</legend>
                  <div className="win-player-options mt-2 grid gap-2 sm:grid-cols-2">
                    {state.players.filter((player) => !winnerIds.includes(player.id)).map((player) => (
                      <button key={player.id} type="button" aria-pressed={loserId === player.id}
                        onClick={() => setLoserId(player.id)}
                        className={`min-h-12 rounded-xl border px-3 font-bold ${loserId === player.id ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-300 bg-white'}`}>
                        {player.name}{player.id === state.players[state.dealerIndex].id ? '（親）' : ''}
                      </button>
                    ))}
                  </div>
                </fieldset>
              )}
              {centerWinner && method === 'RON' && (
                <div className="win-triple-note">
                  <label className="flex min-h-12 items-center gap-3 rounded-xl border-2 border-red-600 bg-red-50 px-3 font-bold text-red-900">
                    <input type="checkbox" checked={multipleRon} onChange={(event) => {
                      setMultipleRon(event.target.checked);
                      if (!event.target.checked) {
                        setWinnerIds([centerWinner]);
                        focusWinner(centerWinner);
                      }
                    }} />
                    ダブロン・トリロン
                  </label>
                  {multipleRon && selectedValue(centerWinner) && (
                    <fieldset className="mt-2">
                      <legend className="font-bold">他のアガリ者</legend>
                      <div className="win-additional-options mt-2 grid gap-2 sm:grid-cols-2">
                        {state.players.filter((player) => player.id !== centerWinner && player.id !== loserId).map((player) => (
                          <label key={player.id} className="flex min-h-12 items-center gap-3 rounded-xl border border-slate-200 px-3">
                            <input type="checkbox" checked={winnerIds.includes(player.id)} onChange={(event) => {
                              setWinnerIds((current) => setSelectedId(current, player.id, event.target.checked));
                              if (event.target.checked) focusWinner(player.id);
                            }} />
                            <span className="font-semibold">{player.name}{player.id === state.players[state.dealerIndex].id ? '（親）' : ''}</span>
                          </label>
                        ))}
                      </div>
                      {state.playerCount === 4 && <p className="mt-1 text-sm text-slate-600">3人選択でトリロン（途中流局）</p>}
                    </fieldset>
                  )}
                  {multipleRon && !selectedValue(centerWinner) && <p className="mt-1 text-sm text-slate-600">まず1人目の点数を入力してください。</p>}
                </div>
              )}
              {!centerWinner && method === 'RON' && state.playerCount === 4 && <p className="win-triple-note text-sm text-slate-600">3人選択でトリロン</p>}
              </div>
              <div className="win-score">
              {!handleTripleRon() && winnerIds.length > 1 && (
                <div className="win-winner-tabs mb-2 flex flex-wrap gap-2" role="group" aria-label="点数を入力するアガリ者">
                  {winnerIds.map((id) => (
                    <button key={id} type="button" aria-pressed={(winnerIds.includes(scoreWinnerId) ? scoreWinnerId : winnerIds[0]) === id}
                      onClick={() => focusWinner(id)}
                      className={`min-h-11 rounded-lg border px-3 font-bold ${(winnerIds.includes(scoreWinnerId) ? scoreWinnerId : winnerIds[0]) === id ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-300'}`}>
                      {state.players.find((player) => player.id === id)?.name} {selectedValue(id) ? '✓' : '未選択'}
                    </button>
                  ))}
                </div>
              )}
              {!handleTripleRon() && winnerIds.filter((id) => id === (winnerIds.includes(scoreWinnerId) ? scoreWinnerId : winnerIds[0])).map((id) => {
                const player = state.players.find((candidate) => candidate.id === id)!;
                const chosen = selectedValue(id);
                const isDealer = id === state.players[state.dealerIndex].id;
                const payment = chosen && calculateRuleWinPayment(chosen, method, isDealer, match.rules);
                const options = handOptions(method);
                const describePayment = (value: WinHandValue) => {
                  const amount = calculateRuleWinPayment(value, method, isDealer, match.rules);
                  if (method === 'RON') return formattedScore(amount.ron);
                  if (isDealer) return `${formattedScore(amount.childPayment)}オール`;
                  return `${formattedScore(amount.childPayment)} / ${formattedScore(amount.dealerPayment)}`;
                };
                const renderFuButton = (han: number, fu: number) => {
                  const label = `${fu}符${han}翻`;
                  const option = options.find((candidate) => candidate.label === label);
                  return option ? (
                    <button type="button" aria-pressed={winnerValues[id] === label}
                      aria-label={`${player.name} ${han}翻${fu}符 ${describePayment(option.value)}`}
                      onClick={() => { setWinnerValues((current) => ({ ...current, [id]: label })); setOtherHanByWinner((current) => ({ ...current, [id]: 0 })); setYakumanOpenByWinner((current) => ({ ...current, [id]: false })); }}
                      className={`min-h-12 w-full rounded-lg border px-1 font-bold ${winnerValues[id] === label ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-300 bg-white'}`}>
                      {describePayment(option.value)}
                    </button>
                  ) : <span aria-label="選択不可" className="text-slate-400">─</span>;
                };
                const otherHan = otherHanByWinner[id];
                return (
                  <fieldset key={id}>
                    <legend className="font-bold">{player.name}の点数</legend>
                    <p className="win-score-description mt-1 text-sm text-slate-600">
                      {method === 'RON' ? 'ロンの基本点' : isDealer ? 'ツモ：子1人あたりの基本支払点' : 'ツモ：子 / 親の基本支払点'}
                      （本場・供託を除く）
                    </p>
                    {!(otherHan > 0) && <div className="win-score-table mt-2 overflow-x-auto" tabIndex={0} role="region" aria-label={`${player.name}の翻と符の点数表`}>
                      <table className="w-full border-separate border-spacing-1 text-center text-sm">
                        <thead><tr><th scope="col">翻＼符</th>{COMMON_FU_VALUES.map((fu) => <th scope="col" key={fu} className="min-w-20">{fu}符</th>)}<th scope="col" className="min-w-20">その他</th></tr></thead>
                        <tbody>{[1, 2, 3, 4].map((han) => (
                          <tr key={han}>
                            <th scope="row" className="whitespace-nowrap">{han}翻</th>
                            {COMMON_FU_VALUES.map((fu) => <td key={fu}>{renderFuButton(han, fu)}</td>)}
                            <td><button type="button" aria-expanded={otherHan === han}
                              aria-label={`${player.name} ${han}翻のその他の符`}
                              onClick={() => setOtherHanByWinner((current) => ({ ...current, [id]: current[id] === han ? 0 : han }))}
                              className="min-h-12 w-full rounded-lg border border-slate-300 bg-white px-2 font-bold">
                              その他
                            </button></td>
                          </tr>
                        ))}</tbody>
                      </table>
                    </div>}
                    {otherHan > 0 && (
                      <div className="win-other-fu mt-3 overflow-x-auto" role="region" tabIndex={0} aria-label={`${player.name} ${otherHan}翻のその他の符`}>
                        <div className="flex items-center justify-between gap-2"><p className="font-bold">{otherHan}翻：その他の符</p>
                          <button type="button" onClick={() => setOtherHanByWinner((current) => ({ ...current, [id]: 0 }))} className="min-h-11 rounded-lg border px-3 font-bold">点数表に戻る</button>
                        </div>
                        {dialogRotation === 90 || dialogRotation === 270 ? (
                          <div className="win-other-fu-grid mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                            {OTHER_FU_VALUES.map((fu) => (
                              <div key={fu} className="min-w-0 text-center text-sm">
                                <span className="font-bold">{fu}符</span>
                                {renderFuButton(otherHan, fu)}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <table className="w-full border-separate border-spacing-1 text-center text-sm">
                            <thead><tr>{OTHER_FU_VALUES.map((fu) => <th scope="col" key={fu} className="min-w-20">{fu}符</th>)}</tr></thead>
                            <tbody><tr>{OTHER_FU_VALUES.map((fu) => <td key={fu}>{renderFuButton(otherHan, fu)}</td>)}</tr></tbody>
                          </table>
                        )}
                      </div>
                    )}
                    <div className="win-limit-heading mt-3">
                      <p className="win-limit-title font-bold">満貫以上</p>
                      {inlineWinActions && renderWinActions()}
                    </div>
                    <div className="win-limit-options mt-2 flex flex-wrap gap-2">
                      {MAIN_LIMIT_OPTIONS.map((option) => (
                        <button key={option.label} type="button" aria-pressed={option.label === '役満' ? Boolean(chosen && chosen.kind === 'LIMIT' && chosen.limit === 'YAKUMAN') : winnerValues[id] === option.label}
                          aria-expanded={option.label === '役満' ? Boolean(yakumanOpenByWinner[id]) : undefined}
                          onClick={() => {
                            if (option.label === '役満') {
                              if (!yakumanOpenByWinner[id]) {
                                setYakumanOpenByWinner((current) => ({ ...current, [id]: true }));
                                setWinnerValues((current) => ({ ...current, [id]: '' }));
                              }
                            } else {
                              setYakumanOpenByWinner((current) => ({ ...current, [id]: false }));
                              setWinnerValues((current) => ({ ...current, [id]: option.label }));
                            }
                          }}
                          className={`min-h-12 rounded-xl border px-3 font-bold ${option.value.limit === 'MANGAN' || option.value.limit === 'HANEMAN' || option.value.limit === 'BAIMAN' ? 'win-limit-wide' : ''} ${(option.label === '役満' ? chosen && chosen.kind === 'LIMIT' && chosen.limit === 'YAKUMAN' : winnerValues[id] === option.label) ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-300 bg-white'}`}>
                          {option.label}
                        </button>
                      ))}
                    </div>
                    {yakumanOpenByWinner[id] && (
                      <div className="win-yakuman-options mt-2 flex flex-wrap gap-2" role="group" aria-label="役満の倍率">
                        {YAKUMAN_OPTIONS.map((option) => (
                          <button key={option.label} type="button" aria-pressed={winnerValues[id] === option.label}
                            onClick={() => setWinnerValues((current) => ({ ...current, [id]: option.label }))}
                            className={`min-h-12 rounded-xl border px-3 font-bold ${winnerValues[id] === option.label ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-300 bg-white'}`}>
                            {option.label === '役満' ? 'シングル役満' : option.label}
                          </button>
                        ))}
                      </div>
                    )}
                    {payment && (
                      <span className="win-selected mt-2 block text-sm text-slate-600">
                        選択中：{winnerValues[id]}　{method === 'RON' ? `ロン ${formattedScore(payment.ron)}点` : isDealer ? `${formattedScore(payment.childPayment)}オール` : `子 ${formattedScore(payment.childPayment)}点 / 親 ${formattedScore(payment.dealerPayment)}点`}
                      </span>
                    )}
                  </fieldset>
                );
              })}
              </div>
              {dialogError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-bold text-red-800">{dialogError}</p>}
              {!inlineWinActions && renderWinActions()}
            </div>
          ) : step === 'PREVIEW' ? renderPreview() : (
            <div className="space-y-4">
              <p className="text-slate-700">この局に新しくリーチ宣言した人を選択してください（複数選択可）。選択した人から各1,000点を引き、供託を加算します。</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {state.players.map((player) => (
                  <label key={player.id} className="flex min-h-12 items-center gap-3 rounded-xl border border-slate-200 px-3">
                    <input type="checkbox" checked={riichiIds.includes(player.id) || Boolean(state.declaredRiichiPlayerIds?.includes(player.id))}
                      disabled={state.declaredRiichiPlayerIds?.includes(player.id)}
                      onChange={(event) => setRiichiIds((current) => setSelectedId(current, player.id, event.target.checked))} />
                    <span className="font-semibold">{player.name}</span>
                  </label>
                ))}
              </div>
              {dialogError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-bold text-red-800">{dialogError}</p>}
              <div className="flex justify-between gap-2">
                <button type="button" onClick={() => setStep('DETAILS')} className={secondaryButtonClass}>戻る</button>
                {centerFlow
                  ? <button type="button" onClick={() => setStep('DETAILS')} className={submitButtonClass}>修正を反映</button>
                  : <button type="button" disabled={busy} onClick={() => void commitAction(makeWinAction())}
                    className={submitButtonClass}>{busy ? '保存中…' : '確定して局を進める'}</button>}
              </div>
            </div>
          )}
        </Modal>
      )}

      {dialog === 'DRAW' && (
        <Modal title={step === 'DETAILS' ? '流局を入力' : step === 'RIICHI' ? 'この局のリーチは？' : '点数の確認'} onClose={closeDialog}>
          {step === 'DETAILS' ? (
            <div className="space-y-4">
              <p className="font-bold">テンパイ者を選択（0人または全員なら罰符なし）</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {state.players.map((player) => (
                  <label key={player.id} className="flex min-h-12 items-center gap-3 rounded-xl border border-slate-200 px-3">
                    <input type="checkbox" checked={tenpaiIds.includes(player.id)}
                      onChange={(event) => setTenpaiIds((current) => setSelectedId(current, player.id, event.target.checked))} />
                    <span className="font-semibold">{player.name}</span>
                  </label>
                ))}
              </div>
              {dialogError && <p role="alert" className="rounded-xl bg-red-50 p-3 font-bold text-red-800">{dialogError}</p>}
              <div className="flex justify-end gap-2">
                {centerFlow && <button type="button" onClick={() => setStep('RIICHI')} className={secondaryButtonClass}>リーチ棒修正</button>}
                <button type="button" onClick={closeDialog} className={secondaryButtonClass}>キャンセル</button>
                <button type="button" onClick={() => centerFlow
                  ? showActionPreview({ type: 'DRAW', tenpaiPlayerIds: tenpaiIds, riichiPlayerIds: riichiIds })
                  : setStep('RIICHI')} className={submitButtonClass}>次へ</button>
              </div>
            </div>
          ) : step === 'PREVIEW' ? renderPreview() : (
            <div className="space-y-4">
              <p>新しくリーチした人を選択してください。リーチ料と供託を処理してからノーテン罰符を反映します。</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {state.players.map((player) => (
                  <label key={player.id} className="flex min-h-12 items-center gap-3 rounded-xl border border-slate-200 px-3">
                    <input type="checkbox" checked={riichiIds.includes(player.id) || Boolean(state.declaredRiichiPlayerIds?.includes(player.id))}
                      disabled={state.declaredRiichiPlayerIds?.includes(player.id)}
                      onChange={(event) => setRiichiIds((current) => setSelectedId(current, player.id, event.target.checked))} />
                    <span className="font-semibold">{player.name}</span>
                  </label>
                ))}
              </div>
              {dialogError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-bold text-red-800">{dialogError}</p>}
              <div className="flex justify-between gap-2">
                <button type="button" onClick={() => setStep('DETAILS')} className={secondaryButtonClass}>戻る</button>
                {centerFlow
                  ? <button type="button" onClick={() => setStep('DETAILS')} className={submitButtonClass}>修正を反映</button>
                  : <button type="button" disabled={busy} onClick={() => void commitAction({ type: 'DRAW', tenpaiPlayerIds: tenpaiIds, riichiPlayerIds: riichiIds })}
                    className={submitButtonClass}>{busy ? '保存中…' : '確定して局を進める'}</button>}
              </div>
            </div>
          )}
        </Modal>
      )}

      {dialog === 'ABORTIVE_DRAW' && (
        <Modal title="途中流局を入力" onClose={closeDialog}>
          <div className="space-y-4">
            <label className="block font-bold">途中流局の種類
              <select className="mt-2 min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3"
                value={abortiveReason} onChange={(event) => setAbortiveReason(event.target.value as typeof abortiveReason)}>
                {availableAbortiveReasons.map((reason) => <option key={reason.value} value={reason.value}>{reason.label}</option>)}
              </select>
            </label>
            {dialogError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-bold text-red-800">{dialogError}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={closeDialog} className={secondaryButtonClass}>キャンセル</button>
              <button type="button" disabled={busy} onClick={() => void commitAction({ type: 'ABORTIVE_DRAW', reason: abortiveReason })}
                className={submitButtonClass}>{busy ? '保存中…' : '確定する'}</button>
            </div>
          </div>
        </Modal>
      )}

      {dialog === 'CHONBO' && (
        <Modal title="チョンボを入力" onClose={closeDialog}>
          <div className="space-y-4">
            <p>チョンボ者を選択してください。罰符は設定ルールに従い、同局を本場+1でやり直します。</p>
            <label className="block font-bold">チョンボ者
              <select className="mt-2 min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3"
                value={chonboId} onChange={(event) => setChonboId(event.target.value)}>
                {state.players.map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}
              </select>
            </label>
            {dialogError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-bold text-red-800">{dialogError}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={closeDialog} className={secondaryButtonClass}>キャンセル</button>
              <button type="button" disabled={busy || !chonboId} onClick={() => void commitAction({ type: 'CHONBO', playerId: chonboId })}
                className={submitButtonClass}>{busy ? '保存中…' : '確定する'}</button>
            </div>
          </div>
        </Modal>
      )}
      {showSettlement && (
        <Modal title="半荘を精算" onClose={() => setShowSettlement(false)}>
          <div className="space-y-4">
            <p className="text-slate-700">供託本数を確認してください。残存供託は設定したルールで処理され、精算後はこの半荘を編集できません。</p>
            <label className="block font-bold">精算対象の供託本数
              <input className="mt-1 min-h-12 w-full rounded-xl border border-slate-300 px-3" type="number" min="0" step="1"
                value={settlementKyotaku} onChange={(event) => setSettlementKyotaku(Number(event.target.value))} />
            </label>
            {actionError && <p role="alert" className="rounded-xl bg-red-50 p-3 font-bold text-red-800">{actionError}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" disabled={busy} onClick={() => setShowSettlement(false)} className={secondaryButtonClass}>キャンセル</button>
              <button type="button" disabled={busy} onClick={() => void confirmSettlement()} className={submitButtonClass}>精算を確定</button>
            </div>
          </div>
        </Modal>
      )}
      {state.ended && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-slate-950/60 p-0 sm:items-center sm:p-5">
          <section role="dialog" aria-modal="true" aria-labelledby="round-ended-title"
            className="w-full max-w-xl rounded-t-3xl bg-white p-6 text-slate-900 shadow-2xl sm:rounded-3xl">
            <h2 id="round-ended-title" className="text-2xl font-black">半荘の終了条件に達しました</h2>
            <p className="mt-3 text-slate-700">終了条件: {state.endReason}。精算を確定するか、精算をキャンセルして局の入力を続けられます。</p>
            <button type="button" disabled={busy} onClick={() => {
              setSettlementKyotaku(state.kyotaku);
              setShowSettlement(true);
            }} className="mt-5 min-h-12 w-full rounded-xl bg-emerald-700 px-5 font-bold text-white disabled:opacity-50">
              供託を確認して精算する
            </button>
            <button type="button" disabled={busy} onClick={() => void handleTableOperation(onResume)}
              className="mt-2 min-h-12 w-full rounded-xl border border-emerald-700 bg-emerald-50 px-5 font-bold text-emerald-900 disabled:opacity-50">
              精算をキャンセルして対局を続ける
            </button>
          </section>
        </div>
      )}
    </main>
  );
}
