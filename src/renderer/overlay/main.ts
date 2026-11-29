import type { AppStatus, AugmentRecommendation } from '../../shared/types';

const champEl = document.getElementById('hud-champion')!;
const searchEl = document.getElementById('hud-search') as HTMLInputElement;
const listEl = document.getElementById('hud-list')!;

let activeChampion = 'Brand';

function renderList(items: AugmentRecommendation[]): void {
  listEl.replaceChildren();
  for (const item of items.slice(0, 8)) {
    const row = document.createElement('div');
    row.className = 'hud-item';

    const left = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'hud-item-title';
    title.textContent = item.name;

    const sub = document.createElement('div');
    sub.className = 'hud-item-sub';
    sub.textContent = `${item.tier} · ${item.matchedTags.join(', ') || 'General'}`;

    left.append(title, sub);

    const grade = document.createElement('div');
    grade.className = 'hud-grade';
    grade.textContent = item.grade;

    row.append(left, grade);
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
  champEl.textContent = `${activeChampion} · ${status.activeGameMode || 'Mayhem Aide'}`;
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
