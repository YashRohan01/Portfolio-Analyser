import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  type CSSProperties,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type Bone, traceBones } from "../lib/bones";
import { isStill } from "../lib/drawing";
import { lastShape, type Outline, rememberShape } from "../lib/outlines";

const HANDOFF = 260;

/** Reads what is known already, but asks for nothing: the page behind the outline does that. */
class QuietClient extends QueryClient {
  override defaultQueryOptions(options: any): any {
    return super.defaultQueryOptions({ ...options, enabled: false });
  }
}

const GhostContext = createContext(false);

const SampleContext = createContext<unknown>(undefined);

/** How many rows the list has that is drawn as an outline here. */
export const useSampleTotal = () => (useContext(SampleContext) as { total?: number } | undefined)?.total ?? 0;

/** Whether this is only drawn as the outline of what will come. */
export const useGhost = () => useContext(GhostContext);

/**
 * Draws a part of the page as its own outline. Headings, labels and buttons look as they will. Everything that
 * depends on the data is invisible, with a grey bar in the place of each line of it.
 */
export function Ghost({ children, className = "" }: { children: ReactNode; className?: string }) {
  const real = useQueryClient();
  const quiet = useMemo(() => new QuietClient({ queryCache: real.getQueryCache() }), [real]);
  const content = useRef<HTMLDivElement>(null);
  const [bones, setBones] = useState<Bone[]>([]);
  useLayoutEffect(() => {
    const element = content.current!;
    const trace = () => setBones(traceBones(element));
    trace();
    const sizes = new ResizeObserver(trace);
    sizes.observe(element);
    const changes = new MutationObserver(trace);
    changes.observe(element, { childList: true, characterData: true, subtree: true });
    return () => {
      sizes.disconnect();
      changes.disconnect();
    };
  }, []);
  return (
    <GhostContext value={true}>
      <QueryClientProvider client={quiet}>
        <div className={`ghost ${className}`} aria-hidden inert>
          <div ref={content} className="ghost-content">
            {children}
          </div>
          <div className="bones">
            {bones.map(({ radius, ...place }, index) => (
              <i key={index} style={{ ...place, borderRadius: radius } as CSSProperties} />
            ))}
          </div>
        </div>
      </QueryClientProvider>
    </GhostContext>
  );
}

/** One line inside a text or heading that stays: a grey bar until it is known. */
export function Unknown({ waiting, children }: { waiting: boolean; children: ReactNode }) {
  const isGhost = useGhost();
  if (!waiting || isGhost) return children;
  return (
    <span className="unknown" aria-hidden>
      {children}
    </span>
  );
}

type Props<Data> = {
  data: Data | undefined;
  /** What to draw until then, and what to remember of the data for the next time. */
  outline: Outline<Data>;
  /** It could not be loaded, so nothing will come. The caller says why. */
  error?: unknown;
  /** Named to screen readers while it loads. Leave it out for a part of a page that has said so already. */
  what?: string;
  /** Draws the data, and before that the outline. Null when there is nothing to show. */
  children: (data: Data) => ReactNode;
};

/** Made once, and kept until the outline has faded out. */
function useSample<Data>(ready: boolean, outline: Outline<Data>): Data | undefined {
  const made = useRef<{ name: string; data: Data } | null>(null);
  if (!ready && made.current?.name !== outline.name) made.current = { name: outline.name, data: outline.make(lastShape(outline)) };
  return made.current?.data;
}

/** The data, or something of the same form until it is there. For what stands outside a `Handoff`, such as a title. */
export function useKnown<Data>(data: Data | undefined, outline: Outline<Data>): Data {
  const isGhost = useGhost();
  useEffect(() => {
    if (data !== undefined && !isGhost) rememberShape(outline, data);
  }, [data]);
  const sample = useSample(data !== undefined, outline);
  return data === undefined ? (sample as Data) : data;
}

/**
 * Shows the outline of something until its data is there. Then the outline fades out on top of it, in the same
 * place, so only the grey bars seem to change. Data that is already known skips the outline.
 */
export function Handoff<Data>({ data, outline, error, what, children }: Props<Data>) {
  const isGhost = useGhost();
  const ready = data !== undefined;
  const [over, setOver] = useState(ready);
  useEffect(() => {
    if (!ready) return setOver(false);
    const timer = setTimeout(() => setOver(true), isStill() ? 0 : HANDOFF);
    return () => clearTimeout(timer);
  }, [ready]);
  useEffect(() => {
    if (ready && !isGhost) rememberShape(outline, data);
  }, [data]);
  const sample = useSample(ready, outline);

  // Inside the outline of a whole page, that one draws the bars
  if (isGhost) return <SampleContext value={ready ? data : sample}>{children(ready ? data : (sample as Data))}</SampleContext>;
  if (error && !ready) return null;
  const page = ready ? children(data) : null;
  const ghost = over || sample === undefined ? null : children(sample);
  if (!page && (!ghost || ready)) return null;
  return (
    <div className="handoff">
      {ready && <div className="handoff-page">{page}</div>}
      {ghost && (
        <Ghost className={ready ? "leaving" : ""}>
          <SampleContext value={sample}>{ghost}</SampleContext>
        </Ghost>
      )}
      {!ready && what && (
        <p className="visually-hidden" role="status">
          Loading {what}…
        </p>
      )}
    </div>
  );
}
