/**
 * Fire TV D-pad spatial navigation. Focusable targets carry `data-nav`; each screen marks its primary
 * CTA with `data-autofocus`. Arrow keys move focus to the nearest target in that direction (by edge
 * gap, with a penalty for targets outside the current row / column). Works under the stage's CSS
 * scale because every rect is measured in the same transformed space.
 */
export type Direction = "up" | "down" | "left" | "right";

export const ARROW_DIRECTIONS: Record<string, Direction> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
};

function isVisible(el: HTMLElement): boolean {
  const box = el.getBoundingClientRect();
  return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== "hidden";
}

export function navTargets(root: ParentNode): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>("[data-nav]")].filter(
    (el) => !(el as HTMLButtonElement).disabled && el.getAttribute("aria-disabled") !== "true" && isVisible(el),
  );
}

/** Focuses the scope's primary CTA (or its first target). Returns false when there is none. */
export function focusPrimary(root: ParentNode | null): boolean {
  if (!root) return false;
  const targets = navTargets(root);
  const primary = targets.find((el) => el.hasAttribute("data-autofocus")) ?? targets[0];
  if (!primary) return false;
  primary.focus({ preventScroll: true });
  return true;
}

/** Moves focus one step; returns true when focus changed. */
export function moveFocus(root: ParentNode, direction: Direction): boolean {
  const targets = navTargets(root);
  const current = document.activeElement instanceof HTMLElement && targets.includes(document.activeElement) ? document.activeElement : null;
  if (!current) return focusPrimary(root);
  const from = current.getBoundingClientRect();
  const fx = from.left + from.width / 2;
  const fy = from.top + from.height / 2;
  const horizontal = direction === "left" || direction === "right";
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const el of targets) {
    if (el === current) continue;
    const box = el.getBoundingClientRect();
    const dx = box.left + box.width / 2 - fx;
    const dy = box.top + box.height / 2 - fy;
    const centerMain = direction === "right" ? dx : direction === "left" ? -dx : direction === "down" ? dy : -dy;
    if (centerMain <= 1) continue;
    // Edge gaps, not center distances: the nearest row/column wins over a far, perfectly aligned one.
    const gap =
      direction === "up" ? from.top - box.bottom : direction === "down" ? box.top - from.bottom : direction === "left" ? from.left - box.right : box.left - from.right;
    const crossGap = horizontal ? Math.max(0, box.top - from.bottom, from.top - box.bottom) : Math.max(0, box.left - from.right, from.left - box.right);
    const score = Math.max(0, gap) + 2 * crossGap + 0.01 * Math.hypot(dx, dy);
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  if (!best) return false;
  best.focus({ preventScroll: true });
  return true;
}
