/** The grey bars of an outline, measured from the real page that is drawn invisibly below them. */
export type Bone = { left: number; top: number; width: number; height: number; radius: string };

/** Pictures and shapes. Each becomes one bone of its own form. */
const SHAPES =
  ".logo, .round-icon, .avatar, .category-mark, .dot, .chip, .count, .spark, .swatch, .mark, .bar-track, .cap-bar, .score, .donut-legend i";
/** Text for screen readers only takes no room. */
const UNSEEN = ".visually-hidden, .chart-tip";
const SMALLEST = 2;
/** How much of a line its letters fill. */
const LETTERS = 0.72;
/** Pieces of text this close together are one bar. */
const TOGETHER = 6;

export function traceBones(root: HTMLElement): Bone[] {
  const origin = root.getBoundingClientRect();
  const bones: Bone[] = [];
  const add = (box: DOMRect, height: number, radius: string) => {
    if (box.width < SMALLEST || box.height < SMALLEST) return;
    const bone = { left: box.left - origin.left, top: box.top - origin.top + (box.height - height) / 2, width: box.width, height, radius };
    const last = bones.at(-1);
    const isSameLine = last && last.top === bone.top && last.height === height && last.radius === radius;
    if (isSameLine && bone.left >= last.left && bone.left - last.left - last.width < TOGETHER)
      last.width = Math.max(last.width, bone.left + bone.width - last.left);
    else bones.push(bone);
  };
  const isShown = (element: Element) => getComputedStyle(element).visibility === "visible";

  for (const shape of root.querySelectorAll<HTMLElement>(SHAPES)) {
    if (isShown(shape) || shape.parentElement?.closest(SHAPES)) continue;
    const box = shape.getBoundingClientRect();
    add(box, box.height, getComputedStyle(shape).borderRadius);
  }
  const range = document.createRange();
  if (!range.getClientRects) return bones; // nothing is laid out in a test without a browser
  const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const text = texts.currentNode;
    const parent = text.parentElement!;
    if (!text.textContent?.trim() || parent.closest(`${SHAPES}, ${UNSEEN}`) || isShown(parent)) continue;
    range.selectNodeContents(text);
    for (const line of range.getClientRects()) add(line, Math.round(line.height * LETTERS), "6px");
  }
  return bones;
}
