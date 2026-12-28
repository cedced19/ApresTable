// Sliding to the previous or the next day with a finger.

/** -1 is the previous day, 1 the next one. */
export type Step = -1 | 1;

/** In pixels. Below, it can still be a tap or the start of a scroll. */
const START = 10;
/** How far the finger has to go, or less if it is quick (in pixels per millisecond). */
const FAR = 70;
const QUICK = { far: 30, speed: 0.35 };
const DURATION = 240;

/**
 * `content` follows the finger over `area`, then what `go` puts in it slides in
 * while the old one slides out. Scrolling and taps work as usual. A mouse is
 * left alone, as it selects text.
 */
export function onSwipe(area: HTMLElement, content: HTMLElement, canGo: (step: Step) => boolean, go: (step: Step) => void) {
  let start: { x: number; y: number; time: number } | null = null;
  let sliding = false;
  let moved = 0;

  area.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary) return end(event, true); // a second finger is for zooming
    if (event.pointerType === "mouse") return;
    start = { x: event.clientX, y: event.clientY, time: event.timeStamp };
    sliding = false;
    moved = 0;
  });

  area.addEventListener("pointermove", (event) => {
    if (!start || !event.isPrimary) return;
    const [x, y] = [event.clientX - start.x, event.clientY - start.y];
    if (!sliding) {
      if (Math.max(Math.abs(x), Math.abs(y)) < START) return;
      if (Math.abs(x) <= Math.abs(y)) return void (start = null); // scrolling
      sliding = true;
      area.setPointerCapture(event.pointerId); // so that the entry under the finger is not tapped
      content.getAnimations().forEach((animation) => animation.cancel());
    }
    moved = canGo(x > 0 ? -1 : 1) ? x : x / 4; // resists when there is nothing on that side
    content.style.transform = `translateX(${moved}px)`;
  });

  const end = (event: PointerEvent, cancelled: boolean) => {
    if (!start) return;
    const [from, speed, slid] = [moved, Math.abs(moved) / (event.timeStamp - start.time), sliding];
    start = null;
    if (!slid) return;
    content.style.transform = "";
    const step = from > 0 ? -1 : 1;
    const enough = Math.abs(from) >= FAR || (Math.abs(from) >= QUICK.far && speed >= QUICK.speed);
    if (cancelled || !enough || !canGo(step)) return void slide(content, from, 0);

    const old = content.cloneNode(true) as HTMLElement;
    old.classList.add("leaving");
    old.inert = true;
    const top = area.getBoundingClientRect().top;
    go(step);
    old.style.top = `${top - area.getBoundingClientRect().top}px`; // where it was on the screen
    area.append(old);
    const width = area.clientWidth;
    const leaving = slide(old, from, -step * width);
    leaving.onfinish = leaving.oncancel = () => old.remove();
    slide(content, from + step * width, 0);
  };
  area.addEventListener("pointerup", (event) => event.isPrimary && end(event, false));
  area.addEventListener("pointercancel", (event) => event.isPrimary && end(event, true));
}

function slide(element: HTMLElement, from: number, to: number): Animation {
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  return element.animate(
    [{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }],
    { duration: calm ? 0 : DURATION, easing: "ease-out" },
  );
}
