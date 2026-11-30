import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const RAW_DIR = path.join(DATA_DIR, 'raw');
const CURATED_DIR = path.join(DATA_DIR, 'curated');
const BUNDLE_PATH = path.join(DATA_DIR, 'bundle.json');
const ICONS_DIR = path.join(ROOT, 'assets', 'icons');

const OFFLINE = process.argv.includes('--offline');
const SKIP_ICONS = process.argv.includes('--no-icons');

const DDRAGON_VERSIONS_URL = 'https://ddragon.leagueoflegends.com/api/versions.json';
const CDRAGON_ARENA_URL =
  'https://raw.communitydragon.org/latest/cdragon/arena/en_us.json';
const CDRAGON_GAME_BASE = 'https://raw.communitydragon.org/latest/game/';

/** Map DDragon item tags to normalized synergy/category tags. */
const DDRAGON_ITEM_TAG_MAP = {
  SpellDamage: 'ap',
  Damage: 'ad',
  AttackSpeed: 'attack-speed',
  CriticalStrike: 'crit',
  OnHit: 'on-hit',
  CooldownReduction: 'ability-haste',
  AbilityHaste: 'ability-haste',
  Boots: 'boots',
  Health: 'tank',
  Armor: 'tank',
  SpellBlock: 'tank',
  Mana: 'mana',
  ManaRegen: 'mana',
  LifeSteal: 'sustain',
  SpellVamp: 'sustain',
  HealthRegen: 'sustain',
  MagicPenetration: 'magic-pen',
  ArmorPenetration: 'armor-pen',
  NonbootsMovement: 'movement',
  Active: 'active',
  Consumable: 'consumable',
  Trinket: 'trinket',
  Slow: 'cc',
  Tenacity: 'tenacity'
};

function mapItemTags(ddragonTags, name, summary) {
  const tags = new Set();
  for (const raw of ddragonTags ?? []) {
    const mapped = DDRAGON_ITEM_TAG_MAP[raw];
    if (mapped) {
      tags.add(mapped);
    } else {
      tags.add(slugify(raw));
    }
  }
  const haystack = `${name} ${summary}`.toLowerCase();
  if (/\b(ability haste)\b/.test(haystack)) tags.add('ability-haste');
  if (/\b(burn|magic damage over)\b/.test(haystack)) tags.add('burn');
  if (/\b(heal and shield power)\b/.test(haystack)) tags.add('heal-shield');
  if (/\b(lethality)\b/.test(haystack)) tags.add('lethality');
  if (/\b(on-hit)\b/.test(haystack)) tags.add('on-hit');
  return Array.from(tags).sort();
}

/** Map DDragon champion class tags to baseline synergy tags. */
const CLASS_TO_TAGS = {
  Mage: ['ap', 'ability-damage', 'ability-haste'],
  Marksman: ['ad', 'attack-speed', 'crit', 'on-hit'],
  Fighter: ['ad', 'ability-haste', 'bruiser'],
  Tank: ['tank', 'cc', 'hp'],
  Support: ['heal-shield', 'ability-haste', 'support'],
  Assassin: ['burst', 'ability-damage', 'dash']
};

function slugify(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function stripHtml(text) {
  return String(text ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeHtmlEntities(text) {
  return String(text ?? '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function formatItemDescription(description, plaintext) {
  const raw = String(description ?? '').trim();
  if (!raw) {
    return stripHtml(plaintext || '');
  }
  const withBreaks = raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<[^>]+>/g, '');
  const decoded = decodeHtmlEntities(withBreaks);
  return decoded
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function mapCdragonTier(rarity) {
  if (rarity === 2 || rarity === 'kPrismatic' || rarity === 'Prismatic') return 'Prismatic';
  if (rarity === 1 || rarity === 'kGold' || rarity === 'Gold') return 'Gold';
  return 'Silver';
}

function inferAugmentTags(name, summary) {
  const haystack = `${name} ${summary}`.toLowerCase();
  const tags = new Set();
  if (/\b(ability power|ap|magic damage)\b/.test(haystack)) tags.add('ap');
  if (/\b(attack damage|ad|physical damage)\b/.test(haystack)) tags.add('ad');
  if (/\b(attack speed)\b/.test(haystack)) tags.add('attack-speed');
  if (/\b(on-hit|on hit|attacks)\b/.test(haystack)) tags.add('on-hit');
  if (/\b(crit|critical)\b/.test(haystack)) tags.add('crit');
  if (/\b(ability haste|cooldown)\b/.test(haystack)) tags.add('ability-haste');
  if (/\b(burn|damage over time|dot)\b/.test(haystack)) tags.add('burn');
  if (/\b(heal|shield)\b/.test(haystack)) tags.add('heal-shield');
  if (/\b(immobilize|stun|root|cc|knock)\b/.test(haystack)) tags.add('cc');
  if (/\b(health|armor|magic resist|tank)\b/.test(haystack)) tags.add('tank');
  if (/\b(dash|blink|movement speed)\b/.test(haystack)) tags.add('dash');
  return Array.from(tags);
}

async function readJsonIfExists(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  return res.json();
}

async function syncRawData() {
  await fs.mkdir(RAW_DIR, { recursive: true });

  if (OFFLINE) {
    console.log('[sync-data] Offline mode: using cached data/raw/*.json');
    return {
      patch: 'offline',
      rawChampions: await readJsonIfExists(path.join(RAW_DIR, 'champions.json'), null),
      rawArena: await readJsonIfExists(path.join(RAW_DIR, 'augments.json'), null),
      rawItems: await readJsonIfExists(path.join(RAW_DIR, 'items.json'), null)
    };
  }

  let patch = 'unknown';
  let rawChampions = null;
  let rawArena = null;
  let rawItems = null;

  try {
    const versions = await fetchJson(DDRAGON_VERSIONS_URL);
    patch = versions[0] ?? 'unknown';
    const champUrl = `https://ddragon.leagueoflegends.com/cdn/${patch}/data/en_US/champion.json`;
    console.log(`[sync-data] Fetching DDragon champions (patch ${patch})...`);
    rawChampions = await fetchJson(champUrl);
    await fs.writeFile(
      path.join(RAW_DIR, 'champions.json'),
      JSON.stringify(rawChampions, null, 2)
    );
  } catch (err) {
    console.warn(`[sync-data] DDragon fetch failed (${err.message}); falling back to cache.`);
    rawChampions = await readJsonIfExists(path.join(RAW_DIR, 'champions.json'), null);
  }

  try {
    if (patch && patch !== 'unknown') {
      const itemUrl = `https://ddragon.leagueoflegends.com/cdn/${patch}/data/en_US/item.json`;
      console.log(`[sync-data] Fetching DDragon items (patch ${patch})...`);
      rawItems = await fetchJson(itemUrl);
      await fs.writeFile(
        path.join(RAW_DIR, 'items.json'),
        JSON.stringify(rawItems, null, 2)
      );
    } else {
      rawItems = await readJsonIfExists(path.join(RAW_DIR, 'items.json'), null);
    }
  } catch (err) {
    console.warn(`[sync-data] DDragon items fetch failed (${err.message}); falling back to cache.`);
    rawItems = await readJsonIfExists(path.join(RAW_DIR, 'items.json'), null);
  }

  try {
    console.log('[sync-data] Fetching CommunityDragon augments...');
    rawArena = await fetchJson(CDRAGON_ARENA_URL);
    await fs.writeFile(
      path.join(RAW_DIR, 'augments.json'),
      JSON.stringify(rawArena, null, 2)
    );
  } catch (err) {
    console.warn(`[sync-data] CDragon fetch failed (${err.message}); falling back to cache.`);
    rawArena = await readJsonIfExists(path.join(RAW_DIR, 'augments.json'), null);
  }

  return { patch, rawChampions, rawArena, rawItems };
}

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function downloadIcon(url, destPath) {
  if (await fileExists(destPath)) {
    return 'cached';
  }
  if (!url || OFFLINE || SKIP_ICONS) {
    return 'missing';
  }
  try {
    const res = await fetch(url);
    if (!res.ok) {
      return 'failed';
    }
    const buf = Buffer.from(await res.arrayBuffer());
    await fs.writeFile(destPath, buf);
    return 'downloaded';
  } catch {
    return 'failed';
  }
}

async function syncIcons(tasks) {
  await fs.mkdir(path.join(ICONS_DIR, 'champions'), { recursive: true });
  await fs.mkdir(path.join(ICONS_DIR, 'augments'), { recursive: true });
  await fs.mkdir(path.join(ICONS_DIR, 'items'), { recursive: true });

  const available = new Set();
  let downloaded = 0;
  let cached = 0;
  let failed = 0;

  const concurrency = 16;
  let cursor = 0;

  async function worker() {
    while (cursor < tasks.length) {
      const task = tasks[cursor++];
      const destPath = path.join(ICONS_DIR, task.iconKey);
      const status = await downloadIcon(task.url, destPath);
      if (status === 'downloaded') {
        downloaded++;
        available.add(task.iconKey);
      } else if (status === 'cached') {
        cached++;
        available.add(task.iconKey);
      } else if (status === 'failed') {
        failed++;
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  console.log(
    `[sync-data] Icons: ${downloaded} downloaded, ${cached} cached, ${failed} failed`
  );
  return available;
}

function buildChampions(rawChampions, curatedChampions, patch, iconTasks) {
  const curatedMap = curatedChampions?.champions ?? {};
  const byId = new Map();

  if (rawChampions?.data) {
    for (const champ of Object.values(rawChampions.data)) {
      const id = slugify(champ.id || champ.name);
      const baseTags = new Set();
      for (const cls of champ.tags ?? []) {
        for (const tag of CLASS_TO_TAGS[cls] ?? []) {
          baseTags.add(tag);
        }
      }
      const curated = curatedMap[id];
      const iconKey = `champions/${id}.png`;
      if (champ.image?.full && patch && patch !== 'unknown' && patch !== 'offline') {
        iconTasks.push({
          iconKey,
          url: `https://ddragon.leagueoflegends.com/cdn/${patch}/img/champion/${champ.image.full}`
        });
      } else {
        iconTasks.push({ iconKey, url: '' });
      }
      const capabilities = new Set(curated?.capabilities ?? []);
      const attackRange = Number(champ.stats?.attackrange ?? 0);
      if (attackRange > 0) {
        capabilities.add(attackRange <= 300 ? 'melee' : 'ranged');
      }
      if (typeof champ.partype === 'string') {
        capabilities.add(champ.partype.toLowerCase() === 'mana' ? 'mana' : 'manaless');
      }
      byId.set(id, {
        id,
        name: champ.name,
        icon: iconKey,
        preferred_tags: curated?.preferredTags ?? Array.from(baseTags),
        anti_synergy_tags: curated?.antiSynergyTags ?? [],
        capabilities: Array.from(capabilities)
      });
    }
  }

  // Ensure any curated-only champions are included even if raw cache is empty.
  for (const [id, curated] of Object.entries(curatedMap)) {
    if (!byId.has(id)) {
      const iconKey = `champions/${id}.png`;
      iconTasks.push({ iconKey, url: '' });
      byId.set(id, {
        id,
        name: id.charAt(0).toUpperCase() + id.slice(1),
        icon: iconKey,
        preferred_tags: curated.preferredTags ?? [],
        anti_synergy_tags: curated.antiSynergyTags ?? [],
        capabilities: curated.capabilities ?? []
      });
    }
  }

  return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name));
}

function buildAugments(rawArena, curatedAugments, iconTasks) {
  const curatedMap = curatedAugments?.augments ?? {};
  const byId = new Map();

  const rawList = Array.isArray(rawArena?.augments) ? rawArena.augments : [];
  for (const aug of rawList) {
    if (!aug?.name) continue;
    const id = slugify(aug.name);
    const tier = mapCdragonTier(aug.rarity);
    const summary = stripHtml(aug.desc || aug.tooltip || '');
    const curated = curatedMap[id];

    const iconKey = `augments/${id}.png`;
    const rawIconPath = aug.iconSmall || aug.iconLarge || '';
    const iconUrl = rawIconPath
      ? `${CDRAGON_GAME_BASE}${String(rawIconPath).replace(/^\/+/, '').toLowerCase()}`
      : '';
    iconTasks.push({ iconKey, url: iconUrl });

    const defaultPower = tier === 'Prismatic' ? 55 : tier === 'Gold' ? 48 : 42;
    byId.set(id, {
      id,
      name: curated?.name ?? aug.name,
      tier: curated?.tier ?? tier,
      icon: iconKey,
      summary: curated?.summary ?? (summary || 'Arena / Mayhem augment.'),
      base_power: curated?.basePower ?? defaultPower,
      tags: curated?.tags ?? inferAugmentTags(aug.name, summary),
      requires: curated?.requires ?? [],
      required_capabilities: curated?.requiredCapabilities ?? [],
      excluded_capabilities: curated?.excludedCapabilities ?? [],
      allowed_champions: curated?.allowedChampions ?? [],
      excluded_champions: curated?.excludedChampions ?? [],
      warnings: curated?.warnings ?? []
    });
  }

  // Include curated augments even if CDragon was unavailable or renamed an entry.
  for (const [id, curated] of Object.entries(curatedMap)) {
    if (!byId.has(id)) {
      const tier = curated.tier ?? 'Gold';
      const defaultPower = tier === 'Prismatic' ? 55 : tier === 'Gold' ? 48 : 42;
      const iconKey = `augments/${id}.png`;
      iconTasks.push({ iconKey, url: '' });
      byId.set(id, {
        id,
        name: curated.name ?? id,
        tier,
        icon: iconKey,
        summary: curated.summary ?? '',
        base_power: curated.basePower ?? defaultPower,
        tags: curated.tags ?? [],
        requires: curated.requires ?? [],
        required_capabilities: curated.requiredCapabilities ?? [],
        excluded_capabilities: curated.excludedCapabilities ?? [],
        allowed_champions: curated.allowedChampions ?? [],
        excluded_champions: curated.excludedChampions ?? [],
        warnings: curated.warnings ?? []
      });
    }
  }

  return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name));
}

function buildItems(rawItems, curatedItems, patch, iconTasks) {
  const curatedMap = curatedItems?.items ?? {};
  const excludedSet = new Set((curatedItems?.excludedIds ?? []).map(String));
  const byId = new Map();

  if (rawItems?.data) {
    for (const [rawId, item] of Object.entries(rawItems.data)) {
      const id = String(rawId);
      const curated = curatedMap[id];
      if (excludedSet.has(id) || curated?.excluded === true) continue;

      const availableOnAram = item?.maps?.['12'] === true;
      const purchasable = item?.gold?.purchasable !== false;
      const inStore = item?.inStore !== false;
      const isSpecial = Boolean(item?.requiredChampion || item?.requiredAlly);
      // DDragon 77xxxx IDs are duplicate mode-specific variants that also flag map 12.
      const isModeVariantDuplicate = id.length >= 6 && id.startsWith('77');

      if (
        !curated &&
        (!availableOnAram || !purchasable || !inStore || isSpecial || isModeVariantDuplicate)
      ) {
        continue;
      }

      const name = curated?.name ?? stripHtml(item.name || id);
      if (!name) continue;

      const summary =
        curated?.summary ??
        formatItemDescription(item.description, item.plaintext);
      const goldTotal = Number(curated?.goldTotal ?? item?.gold?.total ?? 0);
      const goldBase = Number(curated?.goldBase ?? item?.gold?.base ?? 0);
      const depth = Number(curated?.depth ?? item?.depth ?? 1);
      const fromItems = Array.isArray(curated?.fromItems)
        ? curated.fromItems.map(String)
        : Array.isArray(item.from)
          ? item.from.map(String)
          : [];
      const intoItems = Array.isArray(curated?.intoItems)
        ? curated.intoItems.map(String)
        : Array.isArray(item.into)
          ? item.into.map(String)
          : [];
      const tags = curated?.tags ?? mapItemTags(item.tags, name, summary);
      const isBoots =
        curated?.isBoots ??
        (tags.includes('boots') || (item.tags ?? []).includes('Boots'));
      const isStarter =
        curated?.isStarter ??
        (name.startsWith("Guardian's ") ||
          (goldTotal <= 950 && (item.tags ?? []).includes('Lane')));
      const isCompleted =
        curated?.isCompleted ??
        ((intoItems.length === 0 && goldTotal >= 1500) ||
          (isBoots && fromItems.length > 0));

      const iconKey = `items/${id}.png`;
      if (item.image?.full && patch && patch !== 'unknown' && patch !== 'offline') {
        iconTasks.push({
          iconKey,
          url: `https://ddragon.leagueoflegends.com/cdn/${patch}/img/item/${item.image.full}`
        });
      } else {
        iconTasks.push({ iconKey, url: '' });
      }

      byId.set(id, {
        id,
        name,
        icon: iconKey,
        summary,
        gold_total: goldTotal,
        gold_base: goldBase,
        purchasable: Boolean(curated?.purchasable ?? purchasable),
        depth,
        tags,
        from_items: fromItems,
        into_items: intoItems,
        is_completed: Boolean(isCompleted),
        is_boots: Boolean(isBoots),
        is_starter: Boolean(isStarter)
      });
    }
  }

  // Include any curated-only Mayhem items not present in DDragon.
  for (const [rawId, curated] of Object.entries(curatedMap)) {
    const id = String(rawId);
    if (excludedSet.has(id) || curated?.excluded === true || byId.has(id)) continue;
    const iconKey = `items/${id}.png`;
    iconTasks.push({ iconKey, url: '' });
    byId.set(id, {
      id,
      name: curated.name ?? id,
      icon: iconKey,
      summary: curated.summary ?? '',
      gold_total: Number(curated.goldTotal ?? 0),
      gold_base: Number(curated.goldBase ?? 0),
      purchasable: Boolean(curated.purchasable ?? true),
      depth: Number(curated.depth ?? 1),
      tags: curated.tags ?? [],
      from_items: (curated.fromItems ?? []).map(String),
      into_items: (curated.intoItems ?? []).map(String),
      is_completed: Boolean(curated.isCompleted ?? false),
      is_boots: Boolean(curated.isBoots ?? false),
      is_starter: Boolean(curated.isStarter ?? false)
    });
  }

  // Prune into_items / from_items references to items outside the ARAM: Mayhem pool.
  for (const item of byId.values()) {
    item.from_items = item.from_items.filter((refId) => byId.has(refId));
    item.into_items = item.into_items.filter((refId) => byId.has(refId));
  }

  return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name));
}

async function main() {
  const curatedChampions = await readJsonIfExists(
    path.join(CURATED_DIR, 'champions.json'),
    { champions: {} }
  );
  const curatedAugments = await readJsonIfExists(
    path.join(CURATED_DIR, 'augments.json'),
    { augments: {} }
  );
  const curatedItems = await readJsonIfExists(
    path.join(CURATED_DIR, 'items.json'),
    { excludedIds: [], items: {} }
  );
  const curatedBuilds = await readJsonIfExists(
    path.join(CURATED_DIR, 'builds.json'),
    { builds: {} }
  );
  const curatedOverrides = await readJsonIfExists(
    path.join(CURATED_DIR, 'overrides.json'),
    { overrides: [] }
  );
  const empiricalStats = await readJsonIfExists(
    path.join(CURATED_DIR, 'stats.json'),
    { stats: {} }
  );

  const { patch, rawChampions, rawArena, rawItems } = await syncRawData();
  const iconTasks = [];
  const champions = buildChampions(rawChampions, curatedChampions, patch, iconTasks);
  const augments = buildAugments(rawArena, curatedAugments, iconTasks);
  const items = buildItems(rawItems, curatedItems, patch, iconTasks);
  const availableIcons = await syncIcons(iconTasks);

  for (const champ of champions) {
    if (!availableIcons.has(champ.icon)) {
      champ.icon = '';
    }
  }
  for (const aug of augments) {
    if (!availableIcons.has(aug.icon)) {
      aug.icon = '';
    }
  }
  for (const item of items) {
    if (!availableIcons.has(item.icon)) {
      item.icon = '';
    }
  }
  const overrides = (curatedOverrides.overrides ?? []).map((o) => ({
    champion_id: slugify(o.championId),
    augment_id: slugify(o.augmentId),
    score_delta: Number(o.scoreDelta ?? 0),
    note: String(o.note ?? '')
  }));

  const builds = {};
  for (const [rawChampId, entry] of Object.entries(curatedBuilds.builds ?? {})) {
    const champId = slugify(rawChampId);
    if (!champId || !entry || typeof entry !== 'object') continue;
    builds[champId] = {
      boots: entry.boots ? String(entry.boots) : null,
      core: Array.isArray(entry.core) ? entry.core.map(String) : [],
      situational: Array.isArray(entry.situational) ? entry.situational.map(String) : [],
      note: entry.note ? String(entry.note) : ''
    };
  }

  const bundle = {
    version: patch,
    generated_at: new Date().toISOString(),
    champions,
    augments,
    items,
    builds,
    overrides,
    stats: empiricalStats.stats ?? {}
  };

  await fs.writeFile(BUNDLE_PATH, JSON.stringify(bundle, null, 2));
  console.log(
    `[sync-data] Wrote data/bundle.json (${champions.length} champions, ${augments.length} augments, ${items.length} items, ${Object.keys(builds).length} curated builds, ${overrides.length} overrides)`
  );
}

main().catch((err) => {
  console.error('[sync-data] Fatal error:', err);
  process.exit(1);
});
