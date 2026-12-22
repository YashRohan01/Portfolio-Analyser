import type { CSSProperties } from "react";
import type { Insights } from "../api/portfolio";

const RADIUS = 52;
const ROUND = 2 * Math.PI * RADIUS;

export const healthWord = (score: number) => (score >= 80 ? "Very good" : score >= 60 ? "Good" : score >= 40 ? "Fair" : "Needs work");

/** The score as a ring, with every part it is made of. */
export function Health({ health }: { health: Insights["health"] }) {
  return (
    <>
      {health ? (
        <>
          <div className="health">
            <div className="score">
              <svg viewBox="0 0 120 120" aria-hidden>
                <circle className="score-track" cx="60" cy="60" r={RADIUS} />
                <circle
                  className="score-ring"
                  cx="60"
                  cy="60"
                  r={RADIUS}
                  strokeDasharray={`${(ROUND * health.score) / 100} ${ROUND}`}
                  style={{ "--length": (ROUND * health.score) / 100 } as CSSProperties}
                  transform="rotate(-90 60 60)"
                />
              </svg>
              <p>
                <strong>{health.score}</strong>
                <span className="sub">out of 100</span>
              </p>
            </div>
            <p className="score-word">{healthWord(health.score)}</p>
          </div>
          <ul className="bars">
            {health.parts.map((part) => (
              <li key={part.name}>
                <span className="bar-name">{part.name}</span>
                <span />
                <span className="num">{part.score}</span>
                <span className="bar-track">
                  <i style={{ width: `${part.score}%` }} />
                </span>
                <span className="sub bar-note">{part.detail}</span>
              </li>
            ))}
          </ul>
          <p className="hint">The average of the parts above. It is a rule of thumb, not advice.</p>
        </>
      ) : (
        <p className="hint">The score needs a little more to go on. Add more investments, or wait until your funds' holdings are known.</p>
      )}
    </>
  );
}
