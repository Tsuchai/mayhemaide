import type {
  AppStatus,
  AugmentRecommendation,
  AugmentTier,
  AvailabilityFilter,
  ChampionProfile
} from '../../shared/types';
import { createIconElement } from '../assets.js';

const pillRust = document.getElementById('pill-rust')!;
const pillOw = document.getElementById('pill-ow')!;
const pillGame = document.getElementById('pill-game')!;
const pillMode = document.getElementById('pill-mode')!;

const desktopBodyEl = document.getElementById('desktop-body')!;
const toggleSidebarBtn = document.getElementById('toggle-sidebar-btn') as HTMLButtonElement;

const championInput = document.getElementById('champion-input') as HTMLInputElement;
const championListEl = document.getElementById('champion-list')!;
const activeChampionIconSlotEl = document.getElementById('active-champion-icon-slot')!;
const activeChampionNameEl = document.getElementById('active-champion-name')!;
const activeChampionTagsEl = document.getElementById('active-champion-tags')!;
const liveBadgeEl = document.getElementById('live-badge')!;

const searchInput = document.getElementById('search-input') as HTMLInputElement;
const resultsMetaEl = document.getElementById('results-meta')!;
const resultsEl = document.getElementById('results')!;
const toggleOverlayBtn = document.getElementById('toggle-overlay-btn')!;
const tierButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.tier-filters .pill-btn'));

let champions: ChampionProfile[] = [];
let selectedChampion = 'Brand';
let selectedTier: AugmentTier | '' = '';
let selectedAvailability: AvailabilityFilter = 'Available';
let isLiveGameDetected = false;

function normalizeKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function tierClass(tier: AugmentTier): string {
  if (tier === 'Prismatic') return 'tier-prismatic';
  if (tier === 'Gold') return 'tier-gold';
  return 'tier-silver';
}

function renderStatus(status: AppStatus): void {
  pillRust.textContent = status.rustCoreLoaded
    ? `Rust Core v${status.rustCoreVersion ?? '?'}`
    : 'Rust Core: offline';
  pillRust.className = `status-pill ${status.rustCoreLoaded ? 'ok' : 'warn'}`;

  pillOw.textContent = status.overwolfActive ? 'Overwolf: active' : 'Overwolf: standby';
  pillOw.className = `status-pill ${status.overwolfActive ? 'ok' : ''}`;

  pillGame.textContent = status.gameDetected
    ? `LoL: ${status.overlayInjected ? 'injected' : 'detected'}`
    : 'LoL: idle';
  pillGame.className = `status-pill ${status.gameDetected ? 'ok' : ''}`;

  pillMode.textContent = `Mode: ${status.activeGameMode || 'IDLE'}`;

  isLiveGameDetected = status.gameDetected;
  liveBadgeEl.classList.toggle('hidden', !isLiveGameDetected);

  if (status.activeChampion && status.gameDetected) {
    selectedChampion = status.activeChampion;
    renderChampionList();
    renderChampionHeader();
  }
}

function renderChampionHeader(): void {
  const targetKey = normalizeKey(selectedChampion);
  const profile = champions.find(
    (c) => normalizeKey(c.id) === targetKey || normalizeKey(c.name) === targetKey
  );

  const displayName = profile ? profile.name : selectedChampion || 'Brand';
  activeChampionNameEl.textContent = displayName;

  activeChampionIconSlotEl.replaceChildren();
  const iconEl = createIconElement(profile?.icon, displayName, 'champion-header-icon');
  if (iconEl) {
    iconEl.loading = 'eager';
    iconEl.addEventListener('error', () => {
      activeChampionIconSlotEl.classList.add('hidden');
    });
    activeChampionIconSlotEl.appendChild(iconEl);
    activeChampionIconSlotEl.classList.remove('hidden');
  } else {
    activeChampionIconSlotEl.classList.add('hidden');
  }

  activeChampionTagsEl.replaceChildren();

  if (profile && profile.preferredTags.length > 0) {
    for (const tag of profile.preferredTags) {
      const span = document.createElement('span');
      span.className = 'tag';
      span.textContent = tag;
      activeChampionTagsEl.appendChild(span);
    }
  } else {
    const span = document.createElement('span');
    span.className = 'tag';
    span.textContent = 'General profile';
    activeChampionTagsEl.appendChild(span);
  }
}

function renderChampionList(): void {
  const filterKey = normalizeKey(championInput.value.trim());
  const selectedKey = normalizeKey(selectedChampion);

  championListEl.replaceChildren();

  const visible = champions.filter((champ) => {
    if (!filterKey) return true;
    return (
      normalizeKey(champ.name).includes(filterKey) ||
      champ.preferredTags.some((t) => normalizeKey(t).includes(filterKey))
    );
  });

  for (const champ of visible) {
    const btn = document.createElement('button');
    btn.type = 'button';
    const isActive = normalizeKey(champ.name) === selectedKey || normalizeKey(champ.id) === selectedKey;
    btn.className = `champ-item${isActive ? ' active' : ''}`;

    const iconEl = createIconElement(champ.icon, champ.name, 'champ-icon');
    const textWrap = document.createElement('span');
    textWrap.className = 'champ-item-text';

    const nameEl = document.createElement('span');
    nameEl.className = 'champ-item-name';
    nameEl.textContent = champ.name;

    const tagsEl = document.createElement('span');
    tagsEl.className = 'champ-item-tags';
    tagsEl.textContent = champ.preferredTags.join(' · ');

    textWrap.append(nameEl, tagsEl);
    if (iconEl) {
      btn.append(iconEl, textWrap);
    } else {
      btn.append(textWrap);
    }
    btn.addEventListener('click', () => {
      selectedChampion = champ.name;
      renderChampionList();
      renderChampionHeader();
      void refreshRecommendations();
    });

    championListEl.appendChild(btn);
  }

  // Allow querying any custom champion name typed into the filter box.
  const rawTyped = championInput.value.trim();
  if (rawTyped && visible.length === 0) {
    const customBtn = document.createElement('button');
    customBtn.type = 'button';
    customBtn.className = 'champ-item active';

    const nameEl = document.createElement('span');
    nameEl.className = 'champ-item-name';
    nameEl.textContent = `Use "${rawTyped}"`;

    const tagsEl = document.createElement('span');
    tagsEl.className = 'champ-item-tags';
    tagsEl.textContent = 'Custom champion query';

    customBtn.append(nameEl, tagsEl);
    customBtn.addEventListener('click', () => {
      selectedChampion = rawTyped;
      renderChampionHeader();
      void refreshRecommendations();
    });
    championListEl.appendChild(customBtn);
  }
}

function renderRecommendations(items: AugmentRecommendation[]): void {
  resultsEl.replaceChildren();
  resultsMetaEl.textContent = `${items.length} ${items.length === 1 ? 'augment' : 'augments'}`;

  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent =
      'No matching augments found. Try clearing your search filter or make sure the Rust core is built (npm run build:native).';
    resultsEl.appendChild(empty);
    return;
  }

  for (const item of items) {
    const card = document.createElement('article');
    card.className = 'augment-card';

    const head = document.createElement('div');
    head.className = 'augment-head';

    const title = document.createElement('div');
    title.className = 'augment-title';

    const iconEl = createIconElement(item.icon, item.name, 'augment-icon');
    const badge = document.createElement('span');
    badge.className = `tier-badge ${tierClass(item.tier)}`;
    badge.textContent = item.tier;

    const nameSpan = document.createElement('span');
    nameSpan.textContent = item.name;

    if (iconEl) {
      title.append(iconEl, badge, nameSpan);
    } else {
      title.append(badge, nameSpan);
    }

    const score = document.createElement('span');
    score.className = 'score-pill';
    score.textContent = `${item.grade} · ${Math.round(item.score)}`;

    head.append(title, score);

    const desc = document.createElement('p');
    desc.className = 'augment-desc';
    desc.textContent = item.summary;

    card.append(head, desc);

    if (item.pickRate != null || item.winRate != null || item.available === false) {
      const statsRow = document.createElement('div');
      statsRow.className = 'augment-stats';

      if (item.available === false) {
        const unavail = document.createElement('span');
        unavail.className = 'stat-chip unavailable';
        unavail.textContent = 'Unavailable';
        statsRow.appendChild(unavail);
      }

      if (item.pickRate != null) {
        const pr = document.createElement('span');
        pr.className = 'stat-chip';
        pr.textContent = `PR ${item.pickRate.toFixed(2)}%`;
        statsRow.appendChild(pr);
      }

      if (item.winRate != null) {
        const wr = document.createElement('span');
        wr.className = 'stat-chip';
        wr.textContent = `WR ${item.winRate.toFixed(2)}%`;
        statsRow.appendChild(wr);
      }

      if (item.winRateDiff != null) {
        const diff = document.createElement('span');
        const sign = item.winRateDiff >= 0 ? '+' : '';
        diff.className = `stat-chip ${item.winRateDiff >= 0 ? 'pos' : 'neg'}`;
        diff.textContent = `${sign}${item.winRateDiff.toFixed(2)}%`;
        statsRow.appendChild(diff);
      }

      card.appendChild(statsRow);
    }

    if (item.matchedTags.length > 0) {
      const tagRow = document.createElement('div');
      tagRow.className = 'tag-row';
      for (const tag of item.matchedTags) {
        const span = document.createElement('span');
        span.className = 'tag';
        span.textContent = tag;
        tagRow.appendChild(span);
      }
      card.appendChild(tagRow);
    }

    for (const warning of item.warnings) {
      const warnEl = document.createElement('div');
      warnEl.className = 'warning-note';
      warnEl.textContent = warning;
      card.appendChild(warnEl);
    }

    resultsEl.appendChild(card);
  }
}

async function refreshRecommendations(): Promise<void> {
  const items = await window.mayhemApi.recommendAugments({
    championName: selectedChampion || 'Brand',
    searchQuery: searchInput.value.trim() || undefined,
    tierFilter: selectedTier || undefined,
    availabilityFilter: selectedAvailability
  });
  renderRecommendations(items);
}

const SIDEBAR_STORAGE_KEY = 'mayhem-aide:sidebar-collapsed';

function setSidebarCollapsed(collapsed: boolean): void {
  desktopBodyEl.classList.toggle('sidebar-collapsed', collapsed);
  toggleSidebarBtn.setAttribute('aria-expanded', String(!collapsed));
  toggleSidebarBtn.title = collapsed ? 'Expand champions sidebar' : 'Minimize champions sidebar';
  try {
    localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? '1' : '0');
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

async function init(): Promise<void> {
  try {
    setSidebarCollapsed(localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1');
  } catch {
    setSidebarCollapsed(false);
  }

  toggleSidebarBtn.addEventListener('click', () => {
    const isCollapsed = desktopBodyEl.classList.contains('sidebar-collapsed');
    setSidebarCollapsed(!isCollapsed);
  });

  const [status, loadedChampions] = await Promise.all([
    window.mayhemApi.getStatus(),
    window.mayhemApi.listChampions()
  ]);

  champions = loadedChampions;
  if (status.activeChampion) {
    selectedChampion = status.activeChampion;
  } else if (champions.length > 0) {
    selectedChampion = champions[0].name;
  }

  renderStatus(status);
  renderChampionList();
  renderChampionHeader();

  window.mayhemApi.onStatusUpdated((next) => {
    renderStatus(next);
    void refreshRecommendations();
  });

  championInput.addEventListener('input', () => {
    const typed = championInput.value.trim();
    renderChampionList();
    if (typed) {
      const exact = champions.find((c) => normalizeKey(c.name) === normalizeKey(typed));
      selectedChampion = exact ? exact.name : typed;
      renderChampionHeader();
      void refreshRecommendations();
    }
  });

  searchInput.addEventListener('input', () => void refreshRecommendations());

  for (const btn of tierButtons) {
    btn.addEventListener('click', () => {
      if (btn.dataset.availability === 'Unavailable') {
        selectedAvailability = 'Unavailable';
        selectedTier = '';
      } else {
        selectedAvailability = 'Available';
        selectedTier = (btn.dataset.tier as AugmentTier | '') || '';
      }
      for (const b of tierButtons) {
        b.classList.toggle('active', b === btn);
      }
      void refreshRecommendations();
    });
  }

  toggleOverlayBtn.addEventListener('click', () => void window.mayhemApi.toggleOverlay());

  await refreshRecommendations();
}

void init();
