/**
 * Single seam for resolving champion and augment icon keys (e.g. "champions/ahri.png")
 * into URLs loadable by the renderer.
 *
 * TODO(post-mvp): When remote bundle auto-updates are added, switch this resolver to a
 * custom `mayhem-asset://` protocol that serves local bundled icons first and falls back
 * to a persistent `userData` disk cache fetched from DDragon/CDragon.
 */
export function resolveIconUrl(iconKey: string | null | undefined): string | null {
  if (!iconKey) {
    return null;
  }
  const normalized = iconKey.replace(/^\/+/, '');
  if (!normalized) {
    return null;
  }
  return `../assets/icons/${normalized}`;
}

/**
 * Create a lazy-loaded icon element that hides itself cleanly if the asset is missing.
 */
export function createIconElement(
  iconKey: string | null | undefined,
  alt: string,
  className: string
): HTMLImageElement | null {
  const src = resolveIconUrl(iconKey);
  if (!src) {
    return null;
  }
  const img = document.createElement('img');
  img.src = src;
  img.alt = alt;
  img.className = className;
  img.loading = 'lazy';
  img.decoding = 'async';
  img.addEventListener('error', () => {
    img.style.display = 'none';
  });
  return img;
}
