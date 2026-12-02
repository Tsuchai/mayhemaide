import type {
  AppStatus,
  AugmentRecommendation,
  AugmentTier,
  ChampionBuild,
  ItemDefinition
} from '../../shared/types';
import { createIconElement } from '../assets.js';

const champEl = document.getElementById('hud-champion')!;
const buildEl = document.getElementById('hud-build')!;
const searchEl = document.getElementById('hud-search') as HTMLInputElement;
const listEl = document.getElementById('hud-list')!;

let activeChampion = 'Brand';

function tierMeta(tier: AugmentTier): { letter: string; cls: string } {
  if (tier === 'Prismatic') return { letter: 'P', cls: 'prismatic' };
  if (tier === 'Gold') return { letter: 'G', cls: 'gold' };
  return { letter: 'S', cls: 'silver' };
}

function renderList(items: AugmentRecommendation[]): void {
  listEl.replaceChildren();
  const ordered = [...items].sort((a, b) => Number(b.available) - Number(a.available));
  for (const item of ordered.slice(0, 8)) {
    const row = document.createElement('div');
    row.className = item.available ? 'overlay-item' : 'overlay-item is-unavailable';

    const left = document.createElement('div');
    left.className = 'overlay-item-left';

    const title = document.createElement('div');
    title.className = 'overlay-item-title';

    const iconEl = createIconElement(item.icon, item.name, 'overlay-augment-icon');
    const { letter, cls } = tierMeta(item.tier);
    const tierSpan = document.createElement('span');
    tierSpan.className = `tier-char ${cls}`;
    tierSpan.textContent = letter;

    const sep = document.createElement('span');
    sep.textContent = '·';
    sep.style.color = 'var(--text-muted)';

    const nameSpan = document.createElement('span');
    nameSpan.textContent = item.name;

    if (iconEl) {
      title.append(iconEl, tierSpan, sep, nameSpan);
    } else {
      title.append(tierSpan, sep, nameSpan);
    }

    if (!item.available) {
      const unavailSpan = document.createElement('span');
      unavailSpan.className = 'overlay-unavail-badge';
      unavailSpan.textContent = 'Unavail';
      title.append(unavailSpan);
    }

    const sub = document.createElement('div');
    sub.className = 'overlay-item-sub';
    sub.textContent = item.matchedTags.join(', ') || item.tier;

    left.append(title, sub);

    const score = document.createElement('span');
    score.className = 'score-pill';
    score.textContent = `${Math.round(item.score)}`;

    row.append(left, score);
    listEl.appendChild(row);
  }
}

const hudTooltipEl = document.createElement('div');
hudTooltipEl.className = 'hud-item-tooltip hidden';
hudTooltipEl.setAttribute('role', 'tooltip');
document.body.appendChild(hudTooltipEl);

function formatItemCost(item: ItemDefinition): string {
  if (item.goldBase > 0 && item.goldBase < item.goldTotal) {
    return `Cost: ${item.goldTotal} (${item.goldBase})`;
  }
  return `Cost: ${item.goldTotal}`;
}

function showHudItemTooltip(item: ItemDefinition, anchor: HTMLElement): void {
  hudTooltipEl.replaceChildren();

  const nameEl = document.createElement('div');
  nameEl.className = 'hud-tooltip-name';
  nameEl.textContent = item.name;
  hudTooltipEl.appendChild(nameEl);

  if (item.summary) {
    const summaryEl = document.createElement('div');
    summaryEl.className = 'hud-tooltip-summary';
    summaryEl.textContent = item.summary;
    hudTooltipEl.appendChild(summaryEl);
  }

  const costEl = document.createElement('div');
  costEl.className = 'hud-tooltip-cost';
  costEl.textContent = formatItemCost(item);
  hudTooltipEl.appendChild(costEl);

  hudTooltipEl.classList.remove('hidden');

  const anchorRect = anchor.getBoundingClientRect();
  const tipRect = hudTooltipEl.getBoundingClientRect();
  const pad = 8;

  let left = anchorRect.left + anchorRect.width / 2 - tipRect.width / 2;
  left = Math.max(pad, Math.min(left, window.innerWidth - tipRect.width - pad));

  let top = anchorRect.bottom + 6;
  if (top + tipRect.height > window.innerHeight - pad) {
    top = Math.max(pad, anchorRect.top - tipRect.height - 6);
  }

  hudTooltipEl.style.left = `${Math.round(left)}px`;
  hudTooltipEl.style.top = `${Math.round(top)}px`;
}

function hideHudItemTooltip(): void {
  hudTooltipEl.classList.add('hidden');
}

function renderBuild(build: ChampionBuild | null): void {
  buildEl.replaceChildren();
  const slotItems = [
    ...(build?.boots ? [build.boots] : []),
    ...(build?.core ?? [])
  ].slice(0, 6);

  if (slotItems.length === 0) {
    buildEl.classList.add('hidden');
    return;
  }

  buildEl.classList.remove('hidden');

  const label = document.createElement('span');
  label.className = 'hud-build-label';
  label.textContent = 'Build';

  const row = document.createElement('div');
  row.className = 'hud-build-icons';

  for (const item of slotItems) {
    const slot = document.createElement('div');
    slot.className = 'hud-build-slot';

    const iconEl = createIconElement(item.icon, item.name, 'hud-build-icon');
    if (iconEl) {
      slot.appendChild(iconEl);
    } else {
      slot.textContent = item.name.slice(0, 2).toUpperCase();
    }
    slot.addEventListener('mouseenter', () => showHudItemTooltip(item, slot));
    slot.addEventListener('mouseleave', hideHudItemTooltip);
    row.appendChild(slot);
  }

  buildEl.append(label, row);
}

async function refresh(): Promise<void> {
  const query = searchEl.value.trim();
  const [items, build] = await Promise.all([
    window.mayhemApi.recommendAugments({
      championName: activeChampion,
      searchQuery: query || undefined,
      // Default HUD shows only Available augments; Quick-Search queries All as a patch-day fail-safe.
      availabilityFilter: query ? 'All' : 'Available'
    }),
    window.mayhemApi.recommendBuild(activeChampion)
  ]);
  renderBuild(build);
  renderList(items);
}

function applyStatus(status: AppStatus): void {
  activeChampion = status.activeChampion || 'Brand';
  champEl.textContent = `${activeChampion} · ${status.activeGameMode || 'ARAM: Mayhem'}`;
}

async function init(): Promise<void> {
  applyStatus(await window.mayhemApi.getStatus());
  window.mayhemApi.onStatusUpdated((next) => {
    applyStatus(next);
    void refresh();
  });
  searchEl.addEventListener('input', () => void refresh());
  await refresh();
}

void init();
