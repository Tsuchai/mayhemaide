import type { AppStatus, AugmentRecommendation, AugmentTier } from '../../shared/types';
import { createIconElement } from '../assets.js';

const champEl = document.getElementById('hud-champion')!;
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
  for (const item of items.slice(0, 8)) {
    const row = document.createElement('div');
    row.className = 'overlay-item';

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

async function refresh(): Promise<void> {
  const items = await window.mayhemApi.recommendAugments({
    championName: activeChampion,
    searchQuery: searchEl.value.trim() || undefined
  });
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
