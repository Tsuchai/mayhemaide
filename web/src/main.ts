import { ensureWasmReady, listChampions, recommendAugments, recommendBuild } from './api';
import { createIconElement } from './assets';
import type {
  AugmentRecommendation,
  AugmentTier,
  AvailabilityFilter,
  ChampionBuild,
  ChampionProfile,
  ItemDefinition
} from './types';

const pillEngine = document.getElementById('pill-engine')!;
const pillPool = document.getElementById('pill-pool')!;
const shareBtn = document.getElementById('share-btn') as HTMLButtonElement;
const shareBtnLabel = document.getElementById('share-btn-label')!;

const desktopBodyEl = document.getElementById('desktop-body')!;
const toggleSidebarBtn = document.getElementById('toggle-sidebar-btn') as HTMLButtonElement;

const championInput = document.getElementById('champion-input') as HTMLInputElement;
const championListEl = document.getElementById('champion-list')!;
const activeChampionIconSlotEl = document.getElementById('active-champion-icon-slot')!;
const activeChampionNameEl = document.getElementById('active-champion-name')!;
const activeChampionTagsEl = document.getElementById('active-champion-tags')!;

const searchInput = document.getElementById('search-input') as HTMLInputElement;
const buildStripEl = document.getElementById('champion-build')!;
const lockedBarEl = document.getElementById('locked-augments-bar')!;
const resultsMetaEl = document.getElementById('results-meta')!;
const resultsEl = document.getElementById('results')!;
const tierButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.tier-filters .pill-btn'));

const MAX_LOCKED_AUGMENTS = 4;

interface LockedAugment {
  id: string;
  name: string;
  tier: AugmentTier;
  icon: string;
  tags: string[];
}

let champions: ChampionProfile[] = [];
let selectedChampion = 'Brand';
let selectedTier: AugmentTier | '' = '';
let selectedAvailability: AvailabilityFilter = 'Available';
let lockedAugments: LockedAugment[] = [];
let shareResetTimer: number | undefined;

function normalizeKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function tierClass(tier: AugmentTier): string {
  if (tier === 'Prismatic') return 'tier-prismatic';
  if (tier === 'Gold') return 'tier-gold';
  return 'tier-silver';
}

function findChampionProfile(query: string): ChampionProfile | undefined {
  const key = normalizeKey(query);
  if (!key) return undefined;
  return champions.find((c) => normalizeKey(c.id) === key || normalizeKey(c.name) === key);
}

function syncChampionUrl(championNameOrId: string, mode: 'push' | 'replace' = 'replace'): void {
  const profile = findChampionProfile(championNameOrId);
  const paramValue = profile ? profile.id : championNameOrId.trim();
  const url = new URL(window.location.href);
  const prevValue = url.searchParams.get('champ') ?? '';
  if (paramValue) {
    url.searchParams.set('champ', paramValue);
  } else {
    url.searchParams.delete('champ');
  }
  if (mode === 'push' && normalizeKey(paramValue) !== normalizeKey(prevValue)) {
    window.history.pushState(null, '', url.toString());
  } else {
    window.history.replaceState(null, '', url.toString());
  }
}

function getAlreadyPickedTags(): string[] {
  const seen = new Set<string>();
  for (const aug of lockedAugments) {
    for (const tag of aug.tags) {
      seen.add(tag);
    }
  }
  return Array.from(seen);
}

function renderLockedAugmentsBar(): void {
  lockedBarEl.replaceChildren();
  if (lockedAugments.length === 0) {
    lockedBarEl.classList.add('hidden');
    return;
  }

  lockedBarEl.classList.remove('hidden');

  const header = document.createElement('div');
  header.className = 'locked-bar-header';

  const leftInfo = document.createElement('div');
  leftInfo.className = 'tag-row';

  const title = document.createElement('span');
  title.className = 'locked-bar-title';
  title.textContent = `Locked Augments (${lockedAugments.length}/${MAX_LOCKED_AUGMENTS})`;

  const activeTags = getAlreadyPickedTags();
  const sub = document.createElement('span');
  sub.className = 'locked-bar-sub';
  sub.textContent =
    activeTags.length > 0
      ? `Boosting synergy tags: ${activeTags.join(', ')}`
      : 'No compounding synergy tags on locked augments';

  leftInfo.append(title, sub);

  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'locked-clear-btn';
  clearBtn.textContent = 'Clear';
  clearBtn.addEventListener('click', () => {
    lockedAugments = [];
    renderLockedAugmentsBar();
    void refreshRecommendations();
  });

  header.append(leftInfo, clearBtn);

  const chipsRow = document.createElement('div');
  chipsRow.className = 'locked-chips-row';

  for (const aug of lockedAugments) {
    const chip = document.createElement('div');
    chip.className = 'locked-chip';

    const iconEl = createIconElement(aug.icon, aug.name, 'locked-chip-icon');
    const nameSpan = document.createElement('span');
    nameSpan.textContent = aug.name;

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'locked-chip-remove';
    removeBtn.setAttribute('aria-label', `Unlock ${aug.name}`);
    removeBtn.title = `Unlock ${aug.name}`;
    removeBtn.textContent = '×';
    removeBtn.addEventListener('click', () => {
      lockedAugments = lockedAugments.filter((a) => a.id !== aug.id);
      renderLockedAugmentsBar();
      void refreshRecommendations();
    });

    if (iconEl) {
      chip.append(iconEl, nameSpan, removeBtn);
    } else {
      chip.append(nameSpan, removeBtn);
    }
    chipsRow.appendChild(chip);
  }

  lockedBarEl.append(header, chipsRow);
}

function toggleLockAugment(item: AugmentRecommendation): void {
  const exists = lockedAugments.some((a) => a.id === item.id);
  if (exists) {
    lockedAugments = lockedAugments.filter((a) => a.id !== item.id);
  } else if (lockedAugments.length < MAX_LOCKED_AUGMENTS) {
    lockedAugments = [
      ...lockedAugments,
      {
        id: item.id,
        name: item.name,
        tier: item.tier,
        icon: item.icon,
        tags: item.tags.length > 0 ? item.tags : item.matchedTags
      }
    ];
  } else {
    return;
  }
  renderLockedAugmentsBar();
  void refreshRecommendations();
}

function selectChampion(nextChampion: string, historyMode: 'push' | 'replace'): void {
  const changed = normalizeKey(nextChampion) !== normalizeKey(selectedChampion);
  selectedChampion = nextChampion;
  if (changed && lockedAugments.length > 0) {
    lockedAugments = [];
    renderLockedAugmentsBar();
  }
  syncChampionUrl(nextChampion, historyMode);
  renderChampionList();
  renderChampionHeader();
  void refreshRecommendations();
}

function renderChampionHeader(): void {
  const profile = findChampionProfile(selectedChampion);
  const displayName = profile ? profile.name : selectedChampion || 'Brand';
  activeChampionNameEl.textContent = displayName;
  document.title = `${displayName} — Mayhem Aide`;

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
    const isActive =
      normalizeKey(champ.name) === selectedKey || normalizeKey(champ.id) === selectedKey;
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
      selectChampion(champ.name, 'push');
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
      selectChampion(rawTyped, 'push');
    });
    championListEl.appendChild(customBtn);
  }
}

function renderRecommendations(items: AugmentRecommendation[]): void {
  resultsEl.replaceChildren();
  const unit =
    selectedAvailability === 'Event'
      ? items.length === 1
        ? 'event augment'
        : 'event augments'
      : items.length === 1
        ? 'augment'
        : 'augments';
  resultsMetaEl.textContent = `${items.length} ${unit}`;

  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'No matching augments found. Try clearing your search filter.';
    resultsEl.appendChild(empty);
    return;
  }

  for (const item of items) {
    const isLocked = lockedAugments.some((a) => a.id === item.id);
    const card = document.createElement('article');
    card.className = `augment-card${!item.available ? ' is-unavailable' : ''}${isLocked ? ' is-locked' : ''}`;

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

    const headRight = document.createElement('div');
    headRight.className = 'augment-head-right';

    const score = document.createElement('span');
    score.className = 'score-pill';
    score.textContent = `${item.grade} · ${Math.round(item.score)}`;

    const lockBtn = document.createElement('button');
    lockBtn.type = 'button';
    lockBtn.className = `lock-aug-btn${isLocked ? ' active' : ''}`;
    lockBtn.setAttribute('aria-pressed', String(isLocked));
    lockBtn.textContent = isLocked ? 'Locked' : '+ Lock';
    lockBtn.disabled = !isLocked && lockedAugments.length >= MAX_LOCKED_AUGMENTS;
    lockBtn.title = isLocked
      ? 'Unlock augment from your active match build'
      : 'Lock augment to boost Round 2–4 compounding synergy scores';
    lockBtn.addEventListener('click', () => toggleLockAugment(item));

    headRight.append(score, lockBtn);
    head.append(title, headRight);

    const desc = document.createElement('p');
    desc.className = 'augment-desc';
    desc.textContent = item.summary;

    card.append(head, desc);

    if (
      item.pickRate != null ||
      item.winRate != null ||
      item.available === false ||
      item.isEvent === true
    ) {
      const statsRow = document.createElement('div');
      statsRow.className = 'augment-stats';

      if (item.isEvent === true) {
        const evt = document.createElement('span');
        evt.className = 'stat-chip event';
        evt.textContent = 'Event';
        statsRow.appendChild(evt);
      }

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

const itemTooltipEl = document.createElement('div');
itemTooltipEl.className = 'item-tooltip hidden';
itemTooltipEl.setAttribute('role', 'tooltip');
document.body.appendChild(itemTooltipEl);

function formatItemCost(item: ItemDefinition): string {
  if (item.goldBase > 0 && item.goldBase < item.goldTotal) {
    return `Cost: ${item.goldTotal} (${item.goldBase})`;
  }
  return `Cost: ${item.goldTotal}`;
}

function showItemTooltip(item: ItemDefinition, anchor: HTMLElement): void {
  itemTooltipEl.replaceChildren();

  const nameEl = document.createElement('div');
  nameEl.className = 'item-tooltip-name';
  nameEl.textContent = item.name;
  itemTooltipEl.appendChild(nameEl);

  if (item.summary) {
    const summaryEl = document.createElement('div');
    summaryEl.className = 'item-tooltip-summary';
    summaryEl.textContent = item.summary;
    itemTooltipEl.appendChild(summaryEl);
  }

  const costEl = document.createElement('div');
  costEl.className = 'item-tooltip-cost';
  costEl.textContent = formatItemCost(item);
  itemTooltipEl.appendChild(costEl);

  itemTooltipEl.classList.remove('hidden');

  const anchorRect = anchor.getBoundingClientRect();
  const tipRect = itemTooltipEl.getBoundingClientRect();
  const pad = 10;

  let left = anchorRect.left + anchorRect.width / 2 - tipRect.width / 2;
  left = Math.max(pad, Math.min(left, window.innerWidth - tipRect.width - pad));

  let top = anchorRect.bottom + 8;
  if (top + tipRect.height > window.innerHeight - pad) {
    top = Math.max(pad, anchorRect.top - tipRect.height - 8);
  }

  itemTooltipEl.style.left = `${Math.round(left)}px`;
  itemTooltipEl.style.top = `${Math.round(top)}px`;
}

function hideItemTooltip(): void {
  itemTooltipEl.classList.add('hidden');
}

function createBuildItemChip(item: ItemDefinition, badgeText?: string): HTMLElement {
  const chip = document.createElement('div');
  chip.className = 'build-item';
  chip.tabIndex = 0;

  const iconWrap = document.createElement('div');
  iconWrap.className = 'build-item-icon-wrap';

  const iconEl = createIconElement(item.icon, item.name, 'build-item-icon');
  if (iconEl) {
    iconWrap.appendChild(iconEl);
  } else {
    const fallback = document.createElement('span');
    fallback.className = 'build-item-fallback';
    fallback.textContent = item.name.slice(0, 2).toUpperCase();
    iconWrap.appendChild(fallback);
  }

  if (badgeText) {
    const badge = document.createElement('span');
    badge.className = 'build-item-badge';
    badge.textContent = badgeText;
    iconWrap.appendChild(badge);
  }

  const label = document.createElement('span');
  label.className = 'build-item-name';
  label.textContent = item.name;

  chip.append(iconWrap, label);
  chip.addEventListener('mouseenter', () => showItemTooltip(item, chip));
  chip.addEventListener('mouseleave', hideItemTooltip);
  chip.addEventListener('focus', () => showItemTooltip(item, chip));
  chip.addEventListener('blur', hideItemTooltip);
  return chip;
}

function renderChampionBuild(build: ChampionBuild | null): void {
  buildStripEl.replaceChildren();

  if (!build || (!build.boots && build.core.length === 0)) {
    buildStripEl.classList.add('hidden');
    return;
  }

  buildStripEl.classList.remove('hidden');

  const header = document.createElement('div');
  header.className = 'build-header';

  const titleGroup = document.createElement('div');
  titleGroup.className = 'build-title-group';

  const title = document.createElement('span');
  title.className = 'build-title';
  title.textContent = 'Generic Build';

  const sourceBadge = document.createElement('span');
  const source = build.source ?? (build.isCurated ? 'curated' : 'auto');
  sourceBadge.className = `build-source-badge${source === 'curated' ? ' curated' : source === 'empirical' ? ' empirical' : ''}`;
  sourceBadge.textContent =
    source === 'curated' ? 'Curated' : source === 'empirical' ? 'Match Data' : 'Auto';

  titleGroup.append(title, sourceBadge);

  const goldEl = document.createElement('span');
  goldEl.className = 'build-gold';
  goldEl.textContent = `${build.totalGold.toLocaleString()}g`;

  header.append(titleGroup, goldEl);
  buildStripEl.appendChild(header);

  const groupsRow = document.createElement('div');
  groupsRow.className = 'build-groups';

  // Core 6-slot group (Boots + 5 Core)
  const coreGroup = document.createElement('div');
  coreGroup.className = 'build-group';

  const coreLabel = document.createElement('div');
  coreLabel.className = 'build-group-label';
  coreLabel.textContent = 'Core Build';

  const coreRow = document.createElement('div');
  coreRow.className = 'build-items-row build-path-row';

  const corePathItems: Array<{ item: ItemDefinition; badge?: string }> = [];
  if (build.boots) {
    corePathItems.push({ item: build.boots, badge: 'Boots' });
  }
  for (const item of build.core) {
    corePathItems.push({ item });
  }

  corePathItems.forEach((entry, idx) => {
    if (idx > 0) {
      const arrow = document.createElement('span');
      arrow.className = idx === 3 ? 'build-path-arrow build-path-arrow-break' : 'build-path-arrow';
      arrow.setAttribute('aria-hidden', 'true');
      arrow.innerHTML =
        '<svg viewBox="0 0 12 12" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 6h7.5M6.5 2.5L10 6l-3.5 3.5"/></svg>';
      coreRow.appendChild(arrow);
    }
    coreRow.appendChild(createBuildItemChip(entry.item, entry.badge));
  });

  coreGroup.append(coreLabel, coreRow);
  groupsRow.appendChild(coreGroup);

  // Situational group (3 items)
  if (build.situational.length > 0) {
    const sitGroup = document.createElement('div');
    sitGroup.className = 'build-group build-group-situational';

    const sitLabel = document.createElement('div');
    sitLabel.className = 'build-group-label';
    sitLabel.textContent = 'Situational';

    const sitRow = document.createElement('div');
    sitRow.className = 'build-items-row';
    for (const item of build.situational) {
      sitRow.appendChild(createBuildItemChip(item));
    }

    sitGroup.append(sitLabel, sitRow);
    groupsRow.appendChild(sitGroup);
  }

  buildStripEl.appendChild(groupsRow);

  if (build.note) {
    const noteEl = document.createElement('div');
    noteEl.className = 'build-note';
    noteEl.textContent = build.note;
    buildStripEl.appendChild(noteEl);
  }
}

async function refreshRecommendations(): Promise<void> {
  const championName = selectedChampion || 'Brand';
  const rawQuery = searchInput.value.trim();
  const pickedTags = getAlreadyPickedTags();
  // Quick-Search fail-safe: when searching from the default Available view, query 'All'
  // so Event or newly-adjusted patch-day augments still surface (ranked below Available).
  const effectiveAvailability: AvailabilityFilter =
    rawQuery && selectedAvailability === 'Available' ? 'All' : selectedAvailability;

  const [items, build] = await Promise.all([
    recommendAugments({
      championName,
      searchQuery: rawQuery || undefined,
      tierFilter: selectedTier || undefined,
      alreadyPickedTags: pickedTags.length > 0 ? pickedTags : undefined,
      availabilityFilter: effectiveAvailability
    }),
    recommendBuild(championName)
  ]);
  renderChampionBuild(build);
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

async function copyShareLink(): Promise<void> {
  syncChampionUrl(selectedChampion, 'replace');
  try {
    await navigator.clipboard.writeText(window.location.href);
    shareBtnLabel.textContent = 'Copied!';
  } catch {
    shareBtnLabel.textContent = 'URL Updated';
  }
  if (shareResetTimer !== undefined) {
    window.clearTimeout(shareResetTimer);
  }
  shareResetTimer = window.setTimeout(() => {
    shareBtnLabel.textContent = 'Copy Link';
  }, 1500);
}

function resolveChampionFromUrl(): string {
  const requestedChamp = new URLSearchParams(window.location.search).get('champ')?.trim();
  if (requestedChamp) {
    const matched = findChampionProfile(requestedChamp);
    return matched ? matched.name : requestedChamp;
  }
  return champions[0]?.name ?? 'Brand';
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

  shareBtn.addEventListener('click', () => void copyShareLink());

  try {
    const [version, loadedChampions] = await Promise.all([ensureWasmReady(), listChampions()]);
    champions = loadedChampions;

    pillEngine.textContent = `Rust WASM v${version}`;
    pillEngine.className = 'status-pill ok';
    pillPool.textContent = `${champions.length} champions`;
    pillPool.className = 'status-pill ok';

    selectedChampion = resolveChampionFromUrl();
    syncChampionUrl(selectedChampion, 'replace');
    renderChampionList();
    renderChampionHeader();

    window.addEventListener('popstate', () => {
      const nextChamp = resolveChampionFromUrl();
      const changed = normalizeKey(nextChamp) !== normalizeKey(selectedChampion);
      selectedChampion = nextChamp;
      championInput.value = '';
      if (changed && lockedAugments.length > 0) {
        lockedAugments = [];
        renderLockedAugmentsBar();
      }
      renderChampionList();
      renderChampionHeader();
      void refreshRecommendations();
    });

    championInput.addEventListener('input', () => {
      const typed = championInput.value.trim();
      renderChampionList();
      if (typed) {
        const exact = findChampionProfile(typed);
        const nextChamp = exact ? exact.name : typed;
        const changed = normalizeKey(nextChamp) !== normalizeKey(selectedChampion);
        selectedChampion = nextChamp;
        if (changed && lockedAugments.length > 0) {
          lockedAugments = [];
          renderLockedAugmentsBar();
        }
        syncChampionUrl(selectedChampion, 'replace');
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
        } else if (btn.dataset.availability === 'Event') {
          selectedAvailability = 'Event';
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

    await refreshRecommendations();
  } catch (error) {
    pillEngine.textContent = 'Engine: failed';
    pillEngine.className = 'status-pill warn';
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent =
      error instanceof Error
        ? `Failed to initialize WebAssembly engine: ${error.message}`
        : 'Failed to initialize WebAssembly engine.';
    resultsEl.replaceChildren(empty);
  }
}

void init();
