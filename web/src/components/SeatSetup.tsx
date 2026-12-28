import { useState } from 'react';
import type { NewMatchSetup } from './GameSetup';
import { centerSeat } from '../utils/centerSeats';
import { rollDice } from '../utils/dice';
import DiceDisplay from './DiceDisplay';
import FittedText from './FittedText';

interface Props {
  setup: NewMatchSetup;
  busy: boolean;
  onBack: () => void;
  backLabel?: string;
  initialSeats?: string[];
  onStart: (order: string[], dealerId: string) => Promise<void>;
}

export default function SeatSetup({ setup, busy, onBack, backLabel = '設定へ戻る', initialSeats, onStart }: Props) {
  const [seats, setSeats] = useState<string[]>(() =>
    Array.from({ length: setup.rules.playerCount }, (_, index) => initialSeats?.[index] ?? ''));
  const [lastRoll, setLastRoll] = useState<{ index: number; dice: [number, number]; sequence: number } | null>(null);
  const [error, setError] = useState('');
  const ready = seats.every(Boolean) && new Set(seats).size === seats.length;

  function roll(index: number) {
    setError('');
    try {
      const dice = rollDice();
      setLastRoll((previous) => ({ index, dice, sequence: (previous?.sequence ?? 0) + 1 }));
    } catch (cause) {
      setError(cause instanceof Error ? `サイコロを振れませんでした: ${cause.message}` : 'サイコロを振れませんでした。');
    }
  }

  async function start(index: number) {
    if (!ready || busy) return;
    setError('');
    try {
      await onStart(seats, seats[index]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '対局を開始できませんでした。');
    }
  }

  return (
    <main className="center-main">
      <section className="center-table seat-setup" aria-label="場決め・親決め">
        {seats.map((id, index) => {
          const { position, rotation } = centerSeat(setup.rules.playerCount, index);
          return (
            <div className={`center-seat center-seat-${position}`} key={index}>
              <div className={`center-seat-content seat-setup-seat ${lastRoll?.index === index ? 'seat-setup-last-roll' : ''}`}
                style={{ transform: `translate(-50%, -50%) rotate(${rotation}deg)` }}>
                <div className="seat-setup-members" role="group" aria-label={`席${index + 1}のメンバー`}>
                  {setup.players.map((player) => (
                    <button key={player.id} type="button" title={player.name} aria-pressed={id === player.id}
                      disabled={busy || (seats.includes(player.id) && player.id !== id)}
                      onClick={() => setSeats((current) => current.map((seat, i) => i === index ? (seat === player.id ? '' : player.id) : seat))}>
                      <FittedText text={player.name} />
                    </button>
                  ))}
                </div>
                <div className="seat-setup-actions">
                  <button type="button" disabled={busy} onClick={() => roll(index)}><FittedText text="🎲 サイコロ" /></button>
                  <button type="button" disabled={busy || !ready} onClick={() => void start(index)}><FittedText text="親で始める" /></button>
                </div>
              </div>
            </div>
          );
        })}
        <div className="center-controls seat-setup-controls">
          <h1>場決め・親決め</h1>
          <p>各席で名前を選び、起家が「親で始める」を押してください。選択した名前をもう一度押すと解除できます。</p>
          {lastRoll
            ? <div className="seat-setup-dice" key={lastRoll.sequence}><DiceDisplay result={lastRoll.dice} rolling /></div>
            : <p>サイコロを振ってください</p>}
          <button type="button" disabled={busy} onClick={onBack}>{backLabel}</button>
          {error && <p role="alert">{error}</p>}
        </div>
      </section>
    </main>
  );
}
