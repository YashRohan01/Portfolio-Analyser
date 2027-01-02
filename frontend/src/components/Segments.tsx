import { isValidElement, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { type Edges, glideFrames, toClip } from "../lib/glide";
import { usePhone } from "../lib/phone";
import { Choose } from "./Choose";

type Option<Value extends string> = {
  value: Value;
  label: ReactNode;
  /** A shorter name, for a phone without room for the whole one. */
  short?: string;
};
type Props<Value extends string> = {
  label: string;
  options: readonly Option<Value>[];
  value: Value;
  onChange: (value: Value) => void;
  /** Tabs switch what is shown below. A group changes a setting. */
  tabs?: boolean;
};
type LinksProps = {
  label: string;
  /** Pages, by their address. */
  options: readonly Option<string>[];
  value: string;
};

const DURATION = 340;
const BORDER = 1;

/** Ways to get a row of choices on one line of a phone, until one fits: as they are, without icons, with short names, and as a list that opens. */
const FITS = ["full", "plain", "short", "list"] as const;
type Fit = (typeof FITS)[number];

const textOf = (node: ReactNode): string => {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  return isValidElement<{ children?: ReactNode }>(node) ? textOf(node.props.children) : "";
};

/** A wider screen has room for a second line, so nothing is shortened there. */
function useFit(names: string) {
  const isPhone = usePhone();
  const track = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<Fit>("full");
  useLayoutEffect(() => {
    const row = track.current;
    if (!isPhone || !row?.parentElement) return setFit("full");
    let width = 0;
    const measure = () => {
      if (!row.parentElement || row.parentElement.clientWidth === width) return;
      width = row.parentElement.clientWidth;
      const found = FITS.find((way) => {
        row.dataset.fit = way;
        return way === "list" || row.scrollWidth <= row.clientWidth;
      })!;
      setFit(found);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row.parentElement);
    return () => observer.disconnect();
  }, [isPhone, names]);
  return { track, fit: isPhone ? fit : undefined };
}

// The stylesheet shows the name that is being measured. "hidden" is for what reads the page without it
const nameOf = ({ label, short }: Option<string>, fit?: Fit) =>
  short ? (
    <>
      <span className="name-long" hidden={fit === "short"}>{label}</span>
      <span className="name-short" hidden={fit !== "short"}>{short}</span>
    </>
  ) : (
    label
  );

/** All of the choices as a list, where they don't fit beside each other. */
function AsList<Value extends string>({ label, options, value, onChange }: Props<Value>) {
  const choices = options.map((option) => ({ value: option.value, label: textOf(option.label).trim() }));
  return <Choose aria-label={label} choices={choices} value={value} onChange={onChange} />;
}

/** The pill glides to what is chosen: its front edge first, then its back edge. */
function usePill(value: string, options: readonly Option<string>[]) {
  const { track, fit } = useFit(options.map(({ label, short }) => `${textOf(label)} ${short ?? ""}`).join("|"));
  // Two layers glide together: a grey one, and one a pixel smaller on top of it. What shows between them is the border.
  const line = useRef<HTMLSpanElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const resting = useRef<Edges | null>(null);
  const moving = useRef<{ animations: Animation[]; frames: Edges[] } | null>(null);

  const measure = (): Edges | null => {
    const chosen = track.current?.querySelector<HTMLElement>("[data-chosen]");
    if (!track.current || !chosen) return null;
    const { offsetLeft: left, offsetTop: top, offsetWidth: width, offsetHeight: height } = chosen;
    return { left, top, right: track.current.clientWidth - left - width, bottom: track.current.clientHeight - top - height };
  };

  const rest = () => {
    resting.current = measure();
    if (!resting.current || !line.current || !pill.current) return;
    line.current.style.clipPath = toClip(resting.current);
    pill.current.style.clipPath = toClip(resting.current, BORDER);
  };

  useLayoutEffect(() => {
    const last = resting.current;
    let from = last;
    const now = moving.current;
    if (now && now.animations[0].playState === "running") {
      // Tapped again on the way: carry on from where the pill is
      const progress = Number(now.animations[0].effect?.getComputedTiming().progress ?? 1);
      from = now.frames[Math.round(progress * (now.frames.length - 1))];
    }
    for (const animation of now?.animations ?? []) animation.cancel();
    moving.current = null;
    rest();
    const to = resting.current;
    const isStill = matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!from || !to || isStill || !line.current?.animate || !pill.current || (from.left === to.left && from.top === to.top)) return;
    const frames = glideFrames(from, to);
    moving.current = {
      frames,
      animations: [line.current, pill.current].map((layer, index) =>
        layer.animate(
          frames.map((edges) => ({ clipPath: toClip(edges, index * BORDER) })),
          { duration: DURATION },
        ),
      ),
    };
  }, [value]);

  useLayoutEffect(rest, [fit]);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(rest);
    if (track.current) observer.observe(track.current);
    return () => observer.disconnect();
  }, []);

  const layers = (
    <>
      <span ref={line} className="pill pill-line" aria-hidden />
      <span ref={pill} className="pill" aria-hidden />
    </>
  );
  return { track, layers, fit };
}

/** A row of choices. */
export function Segments<Value extends string>({ label, options, value, onChange, tabs }: Props<Value>) {
  const { track, layers, fit } = usePill(value, options);
  const isList = fit === "list";
  return (
    <div
      ref={track}
      className={tabs ? "segments tabs" : "segments"}
      role={tabs && !isList ? "tablist" : "group"}
      aria-label={label}
      data-fit={fit}
    >
      {layers}
      {options.map((option) => {
        const chosen = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role={tabs ? "tab" : undefined}
            aria-selected={tabs ? chosen : undefined}
            aria-pressed={tabs ? undefined : chosen}
            data-chosen={chosen || undefined}
            onClick={() => onChange(option.value)}
          >
            {nameOf(option, fit)}
          </button>
        );
      })}
      {isList && <AsList label={label} options={options} value={value} onChange={onChange} />}
    </div>
  );
}

/** The same row, where each choice is a page with an address of its own. */
export function PageTabs({ label, options, value }: LinksProps) {
  const { track, layers, fit } = usePill(value, options);
  const navigate = useNavigate();
  return (
    <nav ref={track} className="segments tabs" aria-label={label} data-fit={fit}>
      {layers}
      {options.map((option) => {
        const chosen = option.value === value;
        return (
          <Link key={option.value} to={option.value} aria-current={chosen ? "page" : undefined} data-chosen={chosen || undefined}>
            {nameOf(option, fit)}
          </Link>
        );
      })}
      {fit === "list" && <AsList label={label} options={options} value={value} onChange={(to) => navigate(to)} />}
    </nav>
  );
}
