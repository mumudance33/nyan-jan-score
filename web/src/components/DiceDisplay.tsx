import type { CSSProperties } from 'react';

const FACES = [
  { value: 1, pips: [4], rotation: [0, 0] },
  { value: 2, pips: [0, 8], rotation: [0, -90] },
  { value: 3, pips: [0, 4, 8], rotation: [-90, 0] },
  { value: 4, pips: [0, 2, 6, 8], rotation: [90, 0] },
  { value: 5, pips: [0, 2, 4, 6, 8], rotation: [0, 90] },
  { value: 6, pips: [0, 2, 3, 5, 6, 8], rotation: [0, 180] },
] as const;

export default function DiceDisplay({ result, rolling }: { result: [number, number]; rolling: boolean }) {
  return (
    <div className="dice-scene" role="img" aria-label={`サイコロの出目 ${result[0]}と${result[1]}`}>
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
  );
}
