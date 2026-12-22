// Mounting an embed ahead of the screen must also start its network request.
// This never changes autoplay permissions or the player's URL.
export function preloadMountedEmbeds(root: HTMLElement): () => void {
  const prepare = () => {
    root.querySelectorAll<HTMLIFrameElement | HTMLImageElement>('iframe, img').forEach((media) => {
      if (media.getAttribute('loading') !== 'eager') media.setAttribute('loading', 'eager');
    });
  };
  prepare();
  const observer = new MutationObserver(prepare);
  observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['loading'] });
  return () => observer.disconnect();
}

// Viewport margins do not extend through a clipped grid scroller. Observe
// against that scroller itself so upcoming cards can start loading off-screen.
export function embedScrollRoot(element: HTMLElement): HTMLElement | null {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (parent === document.body || parent === document.documentElement) return null;
    if (/^(auto|scroll)$/.test(getComputedStyle(parent).overflowY)) return parent;
  }
  return null;
}