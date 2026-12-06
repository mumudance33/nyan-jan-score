import { useMemo, useState, type FormEvent } from 'react';
import { getDefaultRules, MAX_MATCH_MEMBERS, SANMA_RULES, validateRules } from '../constants/rules';
import type { GameRules, Player, PlayerCount, SanmaRule } from '../types/mahjong';
import type { LastSetup, RosterPlayer } from '../db/mahjongDb';

export interface NewMatchSetup {
  title: string;
  rules: GameRules;
  players: Player[];
  initialPlayerIds: string[];
}

interface GameSetupProps {
  previousSetup?: LastSetup;
  playerRoster: RosterPlayer[];
  onCancel: () => void;
  onStart: (setup: NewMatchSetup) => Promise<void>;
  busy: boolean;
}

const WINDS_TEXT = ['東家', '南家', '西家', '北家'];

export default function GameSetup({ previousSetup, playerRoster, onCancel, onStart, busy }: GameSetupProps) {
  const [usePrevious, setUsePrevious] = useState(Boolean(previousSetup));
  const [playerCount, setPlayerCount] = useState<PlayerCount>(previousSetup?.rules.playerCount ?? 4);
  const [rules, setRules] = useState<GameRules>(previousSetup?.rules ?? getDefaultRules(4));
  const [seats, setSeats] = useState(() => {
    const saved = previousSetup?.players ?? [];
    return Array.from({ length: Math.max(previousSetup?.rules.playerCount ?? 4, saved.length) }, (_, index) => ({
      playerId: saved[index]?.id ?? playerRoster[index]?.id ?? '',
      name: saved[index]?.name ?? playerRoster[index]?.name ?? `プレイヤー${index + 1}`,
    }));
  });
  const [selected, setSelected] = useState<boolean[]>(() => (
    Array.from({ length: Math.max(previousSetup?.rules.playerCount ?? 4, previousSetup?.players.length ?? 0) }, (_, index) => index < (previousSetup?.rules.playerCount ?? 4))
  ));
  const [title, setTitle] = useState('');
  const [formError, setFormError] = useState('');

  const selectedIndexes = useMemo(() => selected.flatMap((isSelected, index) => isSelected ? [index] : []), [selected]);

  function chooseCount(count: PlayerCount) {
    setPlayerCount(count);
    setRules(getDefaultRules(count));
    const removeEmptyFourth = count === 3 && seats.length === 4 && !seats[3].playerId && seats[3].name === 'プレイヤー4';
    const length = removeEmptyFourth ? 3 : Math.max(seats.length, count);
    setSeats((current) => Array.from({ length }, (_, index) => current[index] ?? {
      playerId: playerRoster[index]?.id ?? '', name: playerRoster[index]?.name ?? `プレイヤー${index + 1}`,
    }));
    setSelected(Array.from({ length }, (_, index) => index < count));
    setUsePrevious(false);
  }

  function chooseNewRules() {
    setUsePrevious(false);
    setRules(getDefaultRules(playerCount));
    setSelected((current) => current.map((_, index) => index < playerCount));
  }

  function selectPrevious() {
    if (!previousSetup) return;
    setPlayerCount(previousSetup.rules.playerCount);
    setRules(previousSetup.rules);
    setSeats(Array.from({ length: previousSetup.players.length }, (_, index) => ({
      playerId: previousSetup.players[index]?.id ?? '',
      name: previousSetup.players[index]?.name ?? `プレイヤー${index + 1}`,
    })));
    setSelected(Array.from({ length: previousSetup.players.length }, (_, index) => index < previousSetup.rules.playerCount));
    setUsePrevious(true);
  }

  function updateRule<K extends keyof GameRules>(key: K, value: GameRules[K]) {
    setRules((current) => ({ ...current, [key]: value }));
  }

  function updateNumber(key: 'initialPoints' | 'returnPoints' | 'westExtensionTarget' | 'honbaPoints' | 'notenPenaltyTotal', value: string) {
    const number = Number(value);
    if (Number.isFinite(number)) updateRule(key, number);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError('');
    const orderedIndexes = [...selectedIndexes, ...seats.map((_, index) => index).filter((index) => !selected[index])];
    const players = orderedIndexes.map((index) => {
      const name = seats[index].name.trim();
      const existing = playerRoster.find((player) => player.name.trim() === name);
      return {
        id: seats[index].playerId || existing?.id || crypto.randomUUID(),
        name,
      };
    });
    if (selectedIndexes.length !== playerCount) {
      setFormError(`${playerCount}人を選択してください。`);
      return;
    }
    if (players.some((player) => !player.name)) {
      setFormError('登録するすべてのメンバーの名前を入力してください。');
      return;
    }
    if (new Set(players.map((player) => player.name)).size !== players.length) {
      setFormError('プレイヤー名が重複しています。名前を変更してください。');
      return;
    }
    if (new Set(players.map((player) => player.id)).size !== players.length) {
      setFormError('同じプレイヤーを複数登録することはできません。');
      return;
    }
    if (players.some((player) => playerRoster.some((known) => known.name.trim() === player.name && known.id !== player.id))) {
      setFormError('既存のプレイヤー名を使う場合は、名簿からそのプレイヤーを選択してください。');
      return;
    }
    if (title.trim().length > 20) {
      setFormError('対局名は20文字以内で入力してください。');
      return;
    }
    if (rules.uma.length !== playerCount || rules.uma.some((point) => !Number.isFinite(point))) {
      setFormError(`ウマを${playerCount}人分、数値で入力してください。`);
      return;
    }
    try {
      validateRules(rules);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'ルール設定を確認してください。');
      return;
    }
    try {
      await onStart({ title: title.trim(), rules, players, initialPlayerIds: players.slice(0, playerCount).map((player) => player.id) });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : '対局を開始できませんでした。');
    }
  }

  const fieldClass = 'mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base';
  const numberFieldClass = 'min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base';

  return (
    <main className="mx-auto min-h-screen max-w-5xl px-4 py-6 sm:px-8 sm:py-10">
      <header className="mb-6 flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-bold tracking-widest text-emerald-700">NEW MATCH</p>
          <h1 className="mt-1 text-3xl font-black text-emerald-950">対局を設定</h1>
        </div>
        <button type="button" onClick={onCancel} className="min-h-11 rounded-xl border border-slate-300 bg-white px-4 font-bold">
          戻る
        </button>
      </header>

      <form onSubmit={submit} className="space-y-5">
        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-6">
          <h2 className="text-xl font-bold">ルール</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <button type="button" disabled={!previousSetup} onClick={selectPrevious}
              className={`min-h-12 rounded-xl border px-4 font-bold ${usePrevious ? 'border-emerald-700 bg-emerald-50 text-emerald-900' : 'border-slate-300'}`}>
              前回と同じ設定を使う
            </button>
            <button type="button" onClick={chooseNewRules}
              className={`min-h-12 rounded-xl border px-4 font-bold ${!usePrevious ? 'border-emerald-700 bg-emerald-50 text-emerald-900' : 'border-slate-300'}`}>
              新しいルールを設定する
            </button>
          </div>
          <div className="mt-5">
            <span className="block font-bold">人数</span>
            <div className="mt-2 flex gap-3">
              {([4, 3] as const).map((count) => (
                <button key={count} type="button" disabled={usePrevious} onClick={() => chooseCount(count)}
                  className={`min-h-12 flex-1 rounded-xl border px-4 font-bold disabled:opacity-70 ${playerCount === count ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-300 bg-white'}`}>
                  {count}人麻雀
                </button>
              ))}
            </div>
          </div>
          {!usePrevious && (
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <label className="font-bold">初期持ち点
                <input className={fieldClass} type="number" step="100" value={rules.initialPoints}
                  onChange={(event) => updateNumber('initialPoints', event.target.value)} />
              </label>
              <label className="font-bold">返し点
                <input className={fieldClass} type="number" step="100" value={rules.returnPoints}
                  onChange={(event) => updateNumber('returnPoints', event.target.value)} />
              </label>
              <label className="font-bold">ウマ（1位から）
                <input className={fieldClass} value={rules.uma.join(', ')}
                  onChange={(event) => {
                    const values = event.target.value.split(',').map((part) => part.trim() === '' ? Number.NaN : Number(part));
                    updateRule('uma', values);
                  }}
                  aria-describedby="uma-help" />
                <span id="uma-help" className="mt-1 block text-xs font-normal text-slate-600">カンマ区切りで {playerCount} 個のポイント値を入力</span>
              </label>
              <label className="font-bold">三麻ルール
                <select className={fieldClass} value={rules.sanmaRule}
                  disabled={playerCount !== 3}
                  onChange={(event) => {
                    const sanmaRule = event.target.value as SanmaRule;
                    const selectedRule = SANMA_RULES.find((rule) => rule.id === sanmaRule)!;
                    setRules((current) => ({ ...current, sanmaRule, honbaPoints: selectedRule.honbaPoints }));
                  }}>
                  {SANMA_RULES.map((rule) => <option key={rule.id} value={rule.id}>{rule.label}</option>)}
                </select>
              </label>
              <label className="font-bold">本場（4麻のロン／3麻ルールの基本値）
                <input className={fieldClass} type="number" min="0" step="100" value={rules.honbaPoints}
                  onChange={(event) => updateNumber('honbaPoints', event.target.value)} />
              </label>
              <label className="font-bold">ノーテン罰符（場全体）
                <input className={fieldClass} type="number" min="0" step="100" value={rules.notenPenaltyTotal}
                  onChange={(event) => updateNumber('notenPenaltyTotal', event.target.value)} />
              </label>
              <label className="font-bold">西入基準点
                <input className={fieldClass} type="number" min="0" step="100" value={rules.westExtensionTarget}
                  onChange={(event) => updateNumber('westExtensionTarget', event.target.value)} />
              </label>
              <label className="font-bold">チョンボ罰符
                <select className={fieldClass} value={rules.chonbo.type}
                  onChange={(event) => updateRule('chonbo', { ...rules.chonbo, type: event.target.value as 'MANGAN' | 'FIXED' })}>
                  <option value="MANGAN">満貫相当</option>
                  <option value="FIXED">相手ごとに固定点数</option>
                </select>
                {rules.chonbo.type === 'FIXED' && (
                  <input className={`${fieldClass} mt-2`} aria-label="固定チョンボ点数" type="number" min="100" step="100"
                    value={rules.chonbo.fixedPayment}
                    onChange={(event) => updateRule('chonbo', { ...rules.chonbo, fixedPayment: Number(event.target.value) })} />
                )}
              </label>
              <label className="font-bold">残存供託
                <select className={fieldClass} value={rules.kyotakuSettlement}
                  onChange={(event) => updateRule('kyotakuSettlement', event.target.value as GameRules['kyotakuSettlement'])}>
                  <option value="TOP_TAKES_ALL">トップが全額取得</option>
                  <option value="FORFEIT">消滅</option>
                  <option value="DISTRIBUTE_EVENLY">全員へ均等分配</option>
                </select>
              </label>
              <label className="font-bold">同点順位
                <select className={fieldClass} value={rules.tieRule}
                  onChange={(event) => updateRule('tieRule', event.target.value as GameRules['tieRule'])}>
                  <option value="ATAMAHANE">上家取り</option>
                  <option value="SPLIT">同着・ウマ均等配分</option>
                </select>
              </label>
              <label className="font-bold">端数処理
                <select className={fieldClass} value={rules.pointRounding}
                  onChange={(event) => updateRule('pointRounding', event.target.value as GameRules['pointRounding'])}>
                  <option value="FIVE_CUT_SIX_UP">五捨六入</option>
                  <option value="TENTH_POINT">100点単位（0.1pt）</option>
                </select>
              </label>
              <label className="font-bold">西入
                <select className={fieldClass} value={String(rules.westExtension)}
                  onChange={(event) => updateRule('westExtension', event.target.value === 'true')}>
                  <option value="true">あり</option><option value="false">なし</option>
                </select>
              </label>
              <label className="font-bold">トビ
                <select className={fieldClass} value={String(rules.hasTobi)}
                  onChange={(event) => updateRule('hasTobi', event.target.value === 'true')}>
                  <option value="true">あり</option><option value="false">なし</option>
                </select>
              </label>
              <label className="font-bold">アガリやめ・テンパイやめ
                <select className={fieldClass} value={`${rules.agariYame},${rules.tenpaiYame}`}
                  onChange={(event) => {
                    const [agariYame, tenpaiYame] = event.target.value.split(',').map((value) => value === 'true');
                    setRules((current) => ({ ...current, agariYame, tenpaiYame }));
                  }}>
                  <option value="true,true">両方あり</option>
                  <option value="true,false">アガリやめのみ</option>
                  <option value="false,true">テンパイやめのみ</option>
                  <option value="false,false">両方なし</option>
                </select>
              </label>
              <label className="font-bold">オカ
                <select className={fieldClass} value={String(rules.hasOka)}
                  onChange={(event) => updateRule('hasOka', event.target.value === 'true')}>
                  <option value="true">あり</option><option value="false">なし</option>
                </select>
              </label>
            </div>
          )}
          {usePrevious && previousSetup && (
            <p className="mt-4 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
              前回の{playerCount}人麻雀の設定を引き継ぎます。ルールは対局開始後に変更できません。
            </p>
          )}
        </section>

        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-6">
          <h2 className="text-xl font-bold">対局名・メンバー</h2>
          <label className="mt-4 block font-bold">対局名（任意・20文字以内）
            <input className={fieldClass} value={title} maxLength={20} onChange={(event) => setTitle(event.target.value)}
              placeholder="空欄の場合は日付を使用" />
          </label>
          <p className="mt-5 font-bold">登録メンバー（最大10人）</p>
          <p className="mt-1 text-sm text-slate-600">最初の半荘に参加する{playerCount}人にチェックを入れてください。選択した順に席が決まり、残りは待機します。</p>
          <div className="mt-2 space-y-3">
            {seats.map(({ playerId, name }, index) => (
              <div key={index} className="flex items-center gap-3">
                <label className="flex min-h-12 items-center gap-2 rounded-xl bg-slate-50 px-3">
                  <input type="checkbox" checked={selected[index]} onChange={(event) => {
                    setSelected((current) => current.map((value, i) => i === index ? event.target.checked : value));
                  }} />
                  <span className="w-12 font-bold">{WINDS_TEXT[selectedIndexes.indexOf(index)] ?? '待機'}</span>
                </label>
                <div className="min-w-0 flex-1">
                  <select className={`${fieldClass} mt-0`} aria-label={`${index + 1}人目の名簿プレイヤー`}
                    value={playerId} onChange={(event) => {
                      const selectedId = event.target.value;
                      const selectedPlayer = playerRoster.find((player) => player.id === selectedId);
                      setSeats((current) => current.map((seat, i) => i === index ? {
                        playerId: selectedId,
                        name: selectedPlayer?.name ?? `プレイヤー${index + 1}`,
                      } : seat));
                    }}>
                    <option value="">新しいプレイヤー</option>
                    {playerRoster.map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}
                  </select>
                  <input className={`${numberFieldClass} mt-1`} aria-label={`${index + 1}人目のプレイヤー名`} maxLength={20}
                    value={name} onChange={(event) => setSeats((current) => current.map((seat, i) => i === index
                      ? { ...seat, name: event.target.value } : seat))} />
                </div>
                {index > 0 && (
                  <button type="button" className="min-h-11 rounded-lg border border-slate-300 px-3"
                    aria-label={`${name}を上へ`} onClick={() => {
                      setSeats((current) => current.map((value, i) => i === index ? current[index - 1] : i === index - 1 ? current[index] : value));
                      setSelected((current) => current.map((value, i) => i === index ? current[index - 1] : i === index - 1 ? current[index] : value));
                    }}>↑</button>
                )}
                {seats.length > playerCount && (
                  <button type="button" className="min-h-11 rounded-lg border border-slate-300 px-3"
                    aria-label={`${name}を登録から外す`} onClick={() => {
                      setSeats((current) => current.filter((_, i) => i !== index));
                      setSelected((current) => current.filter((_, i) => i !== index));
                    }}>削除</button>
                )}
              </div>
            ))}
          </div>
          <button type="button" disabled={seats.length >= MAX_MATCH_MEMBERS} className="mt-3 min-h-11 rounded-xl border border-slate-300 px-4 font-bold disabled:opacity-50"
            onClick={() => {
              setSeats((current) => [...current, { playerId: '', name: `プレイヤー${current.length + 1}` }]);
              setSelected((current) => [...current, false]);
            }}>メンバーを追加</button>
          <p className="mt-3 text-sm text-slate-600">登録{seats.length}人・最初の半荘に{selectedIndexes.length}人選択中。名前を変更すると名簿の正式名も更新され、過去の戦績表示にも反映されます。上から選択された順が席順で、1人目が起家です。</p>
        </section>

        {formError && <p role="alert" className="rounded-xl bg-red-50 p-4 font-bold text-red-800">{formError}</p>}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button type="button" onClick={onCancel} className="min-h-12 rounded-xl border border-slate-300 bg-white px-6 font-bold">キャンセル</button>
          <button type="submit" disabled={busy} className="min-h-12 rounded-xl bg-emerald-700 px-6 font-bold text-white disabled:opacity-50">
            {busy ? '開始中…' : 'この設定で対局開始'}
          </button>
        </div>
      </form>
    </main>
  );
}
