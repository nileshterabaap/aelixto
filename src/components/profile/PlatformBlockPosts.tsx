import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { PostSkeleton } from "@/components/PostSkeleton";
import { hasPostBeenPlayed } from "@/lib/playedPosts";
import { nextBlockIndex, ownsPlayer } from "./blockNavigation";

interface Props {
  postIds: string[];
  initialIndex: number;
  scrollRef: RefObject<HTMLDivElement>;
  renderPost: (index: number) => ReactNode;
}

// The opened post loads alone first, so its neighbours never slow it down.
const NEIGHBOUR_PRELOAD_DELAY_MS = 400;

/**
 * The landed post and its never-played neighbours own a player. A swipe keeps
 * the incoming, already-loaded player as it is; the outgoing one is always
 * destroyed and replaced by a fresh instance, so nothing is ever revived.
 */
export function PlatformBlockPosts({ postIds, initialIndex, scrollRef, renderPost }: Props) {
  const [selected, setSelected] = useState(Math.max(0, initialIndex));
  const selectedRef = useRef(selected);
  const slots = useRef(new Map<number, HTMLDivElement>());
  const [viewportHeight, setViewportHeight] = useState(0);
  const busyUntil = useRef(0);
  const programmaticTarget = useRef<number | null>(null);
  // Bumped when a post is left: a new key throws its player away for good.
  const [instances, setInstances] = useState<Record<string, number>>({});
  const [neighboursReady, setNeighboursReady] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setNeighboursReady(true), NEIGHBOUR_PRELOAD_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    const measure = () => setViewportHeight(container.clientHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, [scrollRef]);

  useLayoutEffect(() => {
    const container = scrollRef.current;
    const slot = slots.current.get(selectedRef.current);
    if (!container || !slot || !viewportHeight) return;
    container.scrollTop += slot.getBoundingClientRect().top - container.getBoundingClientRect().top;
  }, [viewportHeight, postIds.length, scrollRef]);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    let settleTimer: ReturnType<typeof setTimeout> | undefined;
    const topOf = (index: number) => {
      const slot = slots.current.get(index);
      return slot ? container.scrollTop + slot.getBoundingClientRect().top - container.getBoundingClientRect().top : container.scrollTop;
    };
    const land = (index: number) => {
      const outgoing = selectedRef.current;
      if (index === outgoing) return;
      selectedRef.current = index;
      setSelected(index);
      const outgoingId = postIds[outgoing];
      if (outgoingId) setInstances((prev) => ({ ...prev, [outgoingId]: (prev[outgoingId] || 0) + 1 }));
    };
    const settle = () => {
      let nearest = selectedRef.current;
      let distance = Infinity;
      slots.current.forEach((_, index) => {
        const delta = Math.abs(topOf(index) - container.scrollTop);
        if (delta < distance) { distance = delta; nearest = index; }
      });
      const target = programmaticTarget.current ?? nextBlockIndex(selectedRef.current, nearest - selectedRef.current, postIds.length);
      programmaticTarget.current = null;
      // A long fling still lands on the adjacent block, never skips ranks.
      container.scrollTo({ top: topOf(target), behavior: "instant" as ScrollBehavior });
      land(target);
    };
    const onScroll = () => {
      if (settleTimer) clearTimeout(settleTimer);
      settleTimer = setTimeout(settle, 160);
    };
    const move = (direction: number) => {
      if (Date.now() < busyUntil.current) return;
      const target = nextBlockIndex(selectedRef.current, direction, postIds.length);
      if (target === selectedRef.current) return;
      busyUntil.current = Date.now() + 650;
      programmaticTarget.current = target;
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      container.scrollTo({ top: topOf(target), behavior: reducedMotion ? "instant" as ScrollBehavior : "smooth" });
      onScroll();
    };
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      event.preventDefault();
      move(event.deltaY);
    };
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement)?.closest("input, textarea, [contenteditable=true]")) return;
      const direction = ["ArrowDown", "PageDown", " "].includes(event.key) ? 1 : ["ArrowUp", "PageUp"].includes(event.key) ? -1 : 0;
      if (!direction) return;
      event.preventDefault();
      move(direction);
    };
    let touchStart: { x: number; y: number } | undefined;
    const onTouchStart = (event: TouchEvent) => {
      const touch = event.touches[0];
      touchStart = touch ? { x: touch.clientX, y: touch.clientY } : undefined;
    };
    const onTouchEnd = (event: TouchEvent) => {
      const touch = event.changedTouches[0];
      if (!touch || !touchStart) return;
      const dy = touchStart.y - touch.clientY;
      const dx = touchStart.x - touch.clientX;
      touchStart = undefined;
      if (Math.abs(dy) >= 55 && Math.abs(dy) > Math.abs(dx)) move(dy);
    };
    // A neighbour above the landed post changes height when it loads or is
    // replaced; shift by the same amount so the landed post never moves.
    const heights = new Map<Element, number>();
    const resizeObserver = new ResizeObserver((entries) => {
      let shift = 0;
      for (const entry of entries) {
        const height = (entry.target as HTMLElement).offsetHeight;
        const before = heights.get(entry.target);
        heights.set(entry.target, height);
        if (before === undefined) continue;
        const index = Number((entry.target as HTMLElement).dataset.blockSlot);
        if (index < selectedRef.current) shift += height - before;
      }
      // Mid-swipe the landing step re-aligns to its target on its own.
      if (shift && programmaticTarget.current === null) container.scrollTop += shift;
    });
    slots.current.forEach((slot) => resizeObserver.observe(slot));
    container.addEventListener("scroll", onScroll, { passive: true });
    container.addEventListener("wheel", onWheel, { passive: false });
    container.addEventListener("keydown", onKey);
    container.addEventListener("touchstart", onTouchStart, { passive: true });
    container.addEventListener("touchend", onTouchEnd, { passive: true });
    return () => {
      if (settleTimer) clearTimeout(settleTimer);
      resizeObserver.disconnect();
      container.removeEventListener("scroll", onScroll);
      container.removeEventListener("wheel", onWheel);
      container.removeEventListener("keydown", onKey);
      container.removeEventListener("touchstart", onTouchStart);
      container.removeEventListener("touchend", onTouchEnd);
    };
  }, [postIds, scrollRef]);

  return postIds.map((id, index) => (
    <div
      key={id}
      ref={(node) => { if (node) slots.current.set(index, node); else slots.current.delete(index); }}
      data-block-slot={index}
      className="snap-start snap-always px-4 py-4"
      style={{ minHeight: viewportHeight || "100%", overflowAnchor: "none" }}
    >
      {ownsPlayer(index, selected, postIds.length, hasPostBeenPlayed(id), neighboursReady) ? (
        <div key={`${id}:${instances[id] || 0}`} data-grid-rank={index + 1}>
          {renderPost(index)}
        </div>
      ) : <PostSkeleton />}
    </div>
  ));
}