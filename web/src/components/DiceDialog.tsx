import { useEffect, useRef, useState, type CSSProperties } from 'react';

const ROLL_DURATION = 1600;
const FACES = [
  { value: 1, pips: [4], rotation: [0, 0] },
  { value: 2, pips: [0, 8], rotation: [0, -90] },
  { value: 3, pips: [0, 4, 8], rotation: [-90, 0] },
  { value: 4, pips: [0, 2, 6, 8], rotation: [90, 0] },
  { value: 5, pips: [0, 2, 4, 6, 8], rotation: [0, 90] },
  { value: 6, pips: [0, 2, 3, 5, 6, 8], rotation: [0, 180] },
] as const;

interface Props {
  result: [number, number];
  onConfirm: () => void;
  onCancel: () => void;
}

export default function DiceDialog({ result, onConfirm, onCancel }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [rolling, setRolling] = useState(true);

  useEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setTimeout(() => setRolling(false), reducedMotion ? 0 : ROLL_DURATION);
    return () => {
      window.clearTimeout(timer);
      if (dialog.open) dialog.close();
    };
  }, []);

  return (
    <dialog ref={dialogRef} className="dice-dialog" aria-labelledby="dice-dialog-title"
      onCancel={(event) => { event.preventDefault(); onCancel(); }}>
      <h2 id="dice-dialog-title">サイコロ</h2>
      <div className="dice-scene" aria-hidden="true">
        {result.map((value, index) => {
          const face = FACES[value - 1];
          return (
            <div className="dice-perspective" key={index}>
              <div className={`dice-cube ${rolling ? 'dice-rolling' : ''}`}
                style={{ '--dice-x': `${face.rotation[0]}deg`, '--dice-y': `${face.rotation[1]}deg` } as CSSProperties}>
                {FACES.map(({ value: faceValue, pips }) => (
                  <div key={faceValue} className={`dice-face dice-face-${faceValue}`}>
                    {Array.from({ length: 9 }, (_, position) => (
                      <span key={position} className={pips.some((pip) => pip === position) ? 'dice-pip' : ''} />
                    ))}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <p className="dice-result" role="status">{rolling ? 'サイコロを振っています…' : `${result[0]} ・ ${result[1]}`}</p>
      <div className="dice-dialog-actions">
        <button type="button" onClick={onCancel} autoFocus>キャンセル</button>
        <button type="button" onClick={onConfirm} disabled={rolling}>OK</button>
      </div>
    </dialog>
  );
}
