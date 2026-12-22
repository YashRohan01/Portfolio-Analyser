import { type ReactNode, useEffect, useState } from "react";

const HANDOFF = 260;

type Props = { ready: boolean; what: string; skeleton: ReactNode; children: () => ReactNode };

/**
 * Shows the outline of a page until its data is there. Then the two cross over: the outline fades out on top
 * while the page fades in below it, in the same place. Data that is already known skips the outline.
 */
export function Handoff({ ready, what, skeleton, children }: Props) {
  const [over, setOver] = useState(ready);
  useEffect(() => {
    if (!ready) return setOver(false);
    const timer = setTimeout(() => setOver(true), HANDOFF);
    return () => clearTimeout(timer);
  }, [ready]);
  return (
    <div className="handoff">
      {ready && <div className={over ? "handoff-page" : "handoff-page arriving"}>{children()}</div>}
      {!over && (
        <div className={ready ? "handoff-skeleton leaving" : "handoff-skeleton"} aria-hidden>
          {skeleton}
        </div>
      )}
      {!ready && (
        <p className="visually-hidden" role="status">
          Loading {what}…
        </p>
      )}
    </div>
  );
}

/** One grey shape. Sizes are in rem, and a width can also be a percentage. */
export function Bone({ width = "100%", height = 1, round }: { width?: string | number; height?: number; round?: boolean }) {
  return (
    <span
      className={round ? "bone bone-round" : "bone"}
      style={{ width: typeof width === "number" ? `${width}rem` : width, height: `${height}rem` }}
    />
  );
}

export function CardSkeleton({ rows = 5, chart }: { rows?: number; chart?: boolean }) {
  return (
    <div className="card">
      <div className="section-head">
        <Bone width={12} height={1.4} />
        <Bone width={8} height={1.8} />
      </div>
      {chart ? (
        <Bone height={20} />
      ) : (
        Array.from({ length: rows }, (_, index) => (
          <div className="bone-row" key={index}>
            <Bone width={`${70 - (index % 3) * 12}%`} height={1.1} />
            <Bone width={5} height={1.1} />
            <Bone width={5} height={1.1} />
          </div>
        ))
      )}
    </div>
  );
}

/** A page with a graph and a table, such as one fund. */
export function PageSkeleton() {
  return (
    <>
      <div className="card">
        <div className="bone-facts">
          {[1, 2, 3, 4].map((item) => (
            <div key={item}>
              <Bone width={5} height={0.9} />
              <Bone width={7} height={1.4} />
            </div>
          ))}
        </div>
      </div>
      <CardSkeleton chart />
      <CardSkeleton />
    </>
  );
}

export function DashboardSkeleton() {
  return (
    <>
      <div className="stats">
        {[1, 2, 3, 4].map((item) => (
          <div className="card stat" key={item}>
            <Bone width={2.75} height={2.75} round />
            <div className="bone-lines">
              <Bone width={6} height={0.9} />
              <Bone width={8} height={1.6} />
              <Bone width={5} height={0.9} />
            </div>
          </div>
        ))}
      </div>
      <div className="split">
        <CardSkeleton chart />
        <CardSkeleton rows={7} />
      </div>
      <CardSkeleton rows={6} />
    </>
  );
}
