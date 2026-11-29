import type { AppStatus, AugmentRecommendation, AugmentTier } from '../../shared/types';

const pillRust = document.getElementById('pill-rust')!;
const pillOw = document.getElementById('pill-ow')!;
const pillGame = document.getElementById('pill-game')!;
const pillMode = document.getElementById('pill-mode')!;

const championInput = document.getElementById('champion-input') as HTMLInputElement;
const searchInput = document.getElementById('search-input') as HTMLInputElement;
const tierSelect = document.getElementById('tier-select') as HTMLSelectElement;
const resultsEl = document.getElementById('results')!;
const toggleOverlayBtn = document.getElementById('toggle-overlay-btn')!;

function renderStatus(status: AppStatus): void {
  pillRust.textContent = status.rustCoreLoaded
    ? `Rust Core: v${status.rustCoreVersion ?? '?'}`
    : 'Rust Core: not built (run npm run build:native)';
  pillRust.className = `pill ${status.rustCoreLoaded ? 'ok' : 'warn'}`;

  pillOw.textContent = status.overwolfActive ? 'Overwolf: active' : 'Overwolf: inactive';
  pillOw.className = `pill ${status.overwolfActive ? 'ok' : 'warn'}`;

  pillGame.textContent = status.gameDetected
    ? `LoL: detected (${status.overlayInjected ? 'overlay injected' : 'attaching'})`
    : 'LoL: idle';
  pillGame.className = `pill ${status.gameDetected ? 'ok' : ''}`;

  pillMode.textContent = `Mode: ${status.activeGameMode || 'IDLE'}`;

  if (status.activeChampion && status.gameDetected) {
    championInput.value = status.activeChampion;
  }
}

function renderRecommendations(items: AugmentRecommendation[]): void {
  resultsEl.replaceChildren();

  if (items.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'subtitle';
    empty.textContent =
      'No augments to show. Make sure the Rust addon is built (`npm run build:native`) or adjust your filter.';
    resultsEl.appendChild(empty);
    return;
  }

  for (const item of items) {
    const card = document.createElement('article');
    card.className = 'card';

    const info = document.createElement('div');
    const title = document.createElement('h3');
    title.textContent = `${item.name} (${item.tier})`;

    const summary = document.createElement('p');
    summary.textContent = item.summary;

    const meta = document.createElement('div');
    meta.className = 'meta';
    for (const tag of item.matchedTags) {
      const span = document.createElement('span');
      span.className = 'tag';
      span.textContent = `#${tag}`;
      meta.appendChild(span);
    }

    info.append(title, summary, meta);

    const grade = document.createElement('div');
    grade.className = 'grade';
    grade.textContent = `${item.grade} · ${Math.round(item.score)}`;

    card.append(info, grade);
    resultsEl.appendChild(card);
  }
}

async function refreshRecommendations(): Promise<void> {
  const tierVal = tierSelect.value as AugmentTier | '';
  const items = await window.mayhemApi.recommendAugments({
    championName: championInput.value.trim() || 'Brand',
    searchQuery: searchInput.value.trim() || undefined,
    tierFilter: tierVal || undefined
  });
  renderRecommendations(items);
}

async function init(): Promise<void> {
  const status = await window.mayhemApi.getStatus();
  renderStatus(status);
  window.mayhemApi.onStatusUpdated((next) => {
    renderStatus(next);
    void refreshRecommendations();
  });

  championInput.addEventListener('input', () => void refreshRecommendations());
  searchInput.addEventListener('input', () => void refreshRecommendations());
  tierSelect.addEventListener('change', () => void refreshRecommendations());
  toggleOverlayBtn.addEventListener('click', () => void window.mayhemApi.toggleOverlay());

  await refreshRecommendations();
}

void init();
