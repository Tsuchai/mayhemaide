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
const ICONS_ONLY = process.argv.includes('--icons-only');
const SKIP_ICONS = process.argv.includes('--no-icons');
const USE_PBE = process.argv.includes('--pbe');
const SKIP_ARAMHEX = process.argv.includes('--no-aramhex');

const DDRAGON_VERSIONS_URL = 'https://ddragon.leagueoflegends.com/api/versions.json';
const ARAMHEX_API_PATCHES_URL =
  'https://api.github.com/repos/czgreat/aramhex-data/contents/patches';
const ARAMHEX_RAW_BASE = 'https://raw.githubusercontent.com/czgreat/aramhex-data/main';
const CDRAGON_BRANCH = USE_PBE ? 'pbe' : 'latest';
const CDRAGON_ROOT = `https://raw.communitydragon.org/${CDRAGON_BRANCH}`;
const CDRAGON_KIWI_BIN_URL = `${CDRAGON_ROOT}/game/maps/modespecificdata/kiwi.bin.json`;
const CDRAGON_AUGMENT_LISTS_URL = `${CDRAGON_ROOT}/plugins/rcp-be-lol-game-data/global/default/v1/augment-lists.json`;
const CDRAGON_CHERRY_AUGMENTS_URL = `${CDRAGON_ROOT}/plugins/rcp-be-lol-game-data/global/default/v1/cherry-augments.json`;
const CDRAGON_ITEMS_BIN_URL = `${CDRAGON_ROOT}/game/items.cdtb.bin.json`;
const CDRAGON_STRINGTABLE_URL = `${CDRAGON_ROOT}/game/en_us/data/menu/en_us/lol.stringtable.json`;
const CDRAGON_GAME_BASE = `${CDRAGON_ROOT}/game/`;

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
    .replace(/%i:[^%\s]+%/g, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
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

function formatNumberPrecision(num, precision = 1) {
  if (!Number.isFinite(num)) return '';
  const factor = 10 ** precision;
  const rounded =
    Math.abs(num - Math.round(num)) < 1e-4 ? Math.round(num) : Math.round(num * factor) / factor;
  return String(rounded);
}

/**
 * Format Riot HTML item tooltip markup (`<stats>`, `<passive>`, `<active>`, `<br>`, `<li>`)
 * into clean multi-line plain text without flattening lines or inserting spaces before punctuation.
 */
export function formatItemDescription(description, plaintext = '') {
  let s = String(description ?? '').trim();
  if (!s) {
    return stripHtml(plaintext || '')
      .replace(/\s+([.,!?;:])/g, '$1')
      .trim();
  }

  // Remove sprite icon macros (`%i:scaleAP%`) and lore flavor quotes (`<flavorText>`).
  s = s.replace(/%i:[^%\s]+%/gi, '');
  s = s.replace(/<flavorText>[\s\S]*?<\/flavorText>/gi, '');

  // Ensure `<stats>` and `<section>` blocks are separated by blank lines.
  s = s.replace(/<\/stats>\s*(?:<br\s*\/?>\s*)*/gi, '\n\n');
  s = s.replace(/<\/section>\s*<section>/gi, '\n\n');

  // Split ability headings that immediately follow a sentence period without `<br><br>` (e.g. Knight's Vow).
  s = s.replace(/([.!?])\s*(<(?:active|passive|aura)\b[^>]*>)/gi, '$1\n\n$2');

  // Convert line breaks and list items (`\b` avoids matching `<lifeSteal>`).
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<li\b[^>]*>/gi, '\n• ');

  // Strip remaining XML/HTML tags without inserting spaces so inline tags before `.` or `,` stay tight.
  s = s.replace(/<[^>]+>/g, '');
  s = decodeHtmlEntities(s);

  const normalized = s
    .split('\n')
    .map((line) =>
      line
        .replace(/[ \t]+/g, ' ')
        .replace(/\s*\(\s*0s?\s*\)/gi, '')
        .replace(/\s+([.,!?;:])/g, '$1')
        .replace(/[ \t]+/g, ' ')
        .trim()
    )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // Deduplicate accidental back-to-back identical blocks in Riot mode-variant descriptions.
  const blocks = normalized.split('\n\n');
  const deduped = blocks.filter((blk, idx) => idx === 0 || blk !== blocks[idx - 1]);
  return deduped.join('\n\n');
}

function fnv1aHash(name) {
  let h = 0x811c9dc5;
  const lower = String(name ?? '').toLowerCase();
  for (let i = 0; i < lower.length; i++) {
    h ^= lower.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `{${h.toString(16).padStart(8, '0')}}`;
}

const ITEM_STAT_LABELS = {
  0: 'AP',
  1: 'Armor',
  2: 'AD',
  3: 'Attack Speed',
  5: 'Magic Resist',
  6: 'Move Speed',
  7: 'Crit Chance',
  11: 'Ability Haste',
  12: 'Health',
  18: 'Life Steal',
  26: 'Omnivamp',
  28: 'Lethality',
  29: 'Armor Pen',
  30: 'Magic Pen',
  34: 'Heal & Shield Power'
};

function itemStatLabel(mStat, mStatFormula, partType) {
  if (partType === 'AbilityResourceByCoefficientCalculationPart') {
    return mStatFormula === 2 ? 'bonus Mana' : 'Mana';
  }
  const base = ITEM_STAT_LABELS[mStat ?? 0] ?? 'AP';
  if (base === 'AP') return 'AP';
  if (mStatFormula === 2) return `bonus ${base}`;
  if (mStatFormula === 1) return `base ${base}`;
  return base;
}

function buildItemDataValueMap(itemBin) {
  const dvMap = new Map();
  const setVal = (rawKey, rawVal) => {
    const val = Number(rawVal);
    if (!rawKey || !Number.isFinite(val)) return;
    const lower = String(rawKey).toLowerCase();
    dvMap.set(lower, val);
    dvMap.set(fnv1aHash(lower), val);
  };

  for (const dv of itemBin?.mDataValues ?? []) {
    if (dv?.mValue !== undefined) setVal(dv.mName, dv.mValue);
  }
  // Apply ARAM-specific balance overrides (e.g. Heartsteel, Liandry's, Tear/RoA, Lifeline cooldowns).
  for (const dv of itemBin?.DataValuesModeOverride?.ARAM?.DataValues ?? []) {
    if (dv?.mValue !== undefined) setVal(dv.mName, dv.mValue);
  }
  if (Array.isArray(itemBin?.mEffectAmount)) {
    itemBin.mEffectAmount.forEach((v, idx) => setVal(`Effect${idx + 1}Amount`, v));
  }

  const statFields = [
    ['FlatMagicDamageMod', itemBin?.mFlatMagicDamageMod],
    ['FlatPhysicalDamageMod', itemBin?.mFlatPhysicalDamageMod],
    ['FlatHPPoolMod', itemBin?.mFlatHPPoolMod],
    ['FlatMPPoolMod', itemBin?.flatMPPoolMod ?? itemBin?.mFlatMPPoolMod],
    ['FlatArmorMod', itemBin?.mFlatArmorMod],
    ['FlatSpellBlockMod', itemBin?.mFlatSpellBlockMod],
    ['FlatMovementSpeedMod', itemBin?.mFlatMovementSpeedMod],
    ['PercentMovementSpeedMod', itemBin?.mPercentMovementSpeedMod],
    ['PercentAttackSpeedMod', itemBin?.mPercentAttackSpeedMod],
    ['FlatCritChanceMod', itemBin?.mFlatCritChanceMod],
    ['PercentLifeStealMod', itemBin?.mPercentLifeStealMod],
    ['FlatHPRegenMod', itemBin?.flatHPRegenMod ?? itemBin?.mFlatHPRegenMod],
    ['FlatMPRegenMod', itemBin?.flatMPRegenMod ?? itemBin?.mFlatMPRegenMod],
    ['PercentBaseHPRegenMod', itemBin?.mPercentBaseHPRegenMod],
    ['PercentBaseMPRegenMod', itemBin?.mPercentBaseMPRegenMod],
    ['PercentMagicPenetrationMod', itemBin?.mPercentMagicPenetrationMod],
    ['PercentArmorPenetrationMod', itemBin?.mPercentArmorPenetrationMod],
    ['PercentBonusArmorPenetrationMod', itemBin?.mPercentBonusArmorPenetrationMod],
    ['AbilityHasteMod', itemBin?.mAbilityHasteMod],
    ['PhysicalLethality', itemBin?.PhysicalLethality]
  ];
  for (const [k, v] of statFields) {
    if (v !== undefined) setVal(k, v);
  }
  return dvMap;
}

function evalItemBreakpointsRange(part) {
  const start = Number(part.mLevel1Value ?? 0);
  let cur = start;
  let rate = Number(part.mInitialBonusPerLevel ?? 0);
  const byLevel = new Map();
  for (const bp of part.mBreakpoints ?? []) {
    if (bp?.mLevel) byLevel.set(Number(bp.mLevel), bp);
  }
  for (let lvl = 2; lvl <= 18; lvl++) {
    const bp = byLevel.get(lvl);
    if (bp) {
      if (bp.mBonusPerLevelAtAndAfter !== undefined) rate = Number(bp.mBonusPerLevelAtAndAfter);
      if (bp.mAdditionalBonusAtThisLevel !== undefined) cur += Number(bp.mAdditionalBonusAtThisLevel);
    }
    cur += rate;
  }
  return [start, cur];
}

function evalItemPart(part, dvMap, asPercent = false) {
  if (!part || typeof part !== 'object') return null;
  const t = part.__type;
  const getDv = (key) => (key ? dvMap.get(String(key).toLowerCase()) : undefined);
  const pctMult = asPercent ? 100 : 1;

  if (t === 'NumberCalculationPart') {
    const n = Number(part.mNumber ?? 0) * pctMult;
    return { kind: 'range', min: n, max: n, isPct: asPercent };
  }
  if (t === 'NamedDataValueCalculationPart') {
    const raw = getDv(part.mDataValue);
    if (raw === undefined) return null;
    const n = raw * pctMult;
    return { kind: 'range', min: n, max: n, isPct: asPercent };
  }
  if (t === 'ProductOfSubPartsCalculationPart') {
    const p1 = evalItemPart(part.mPart1, dvMap, false);
    const p2 = evalItemPart(part.mPart2, dvMap, false);
    if (!p1 || !p2 || p1.kind !== 'range' || p2.kind !== 'range') return null;
    return {
      kind: 'range',
      min: p1.min * p2.min * pctMult,
      max: p1.max * p2.max * pctMult,
      isPct: asPercent
    };
  }
  if (t === 'ByCharLevelInterpolationCalculationPart') {
    const s = Number(part.mStartValue ?? 0) * pctMult;
    const e = Number(part.mEndValue ?? s) * pctMult;
    return { kind: 'range', min: s, max: e, isPct: asPercent };
  }
  if (t === 'ByCharLevelBreakpointsCalculationPart') {
    const [s, e] = evalItemBreakpointsRange(part);
    return { kind: 'range', min: s * pctMult, max: e * pctMult, isPct: asPercent };
  }
  if (t === 'StatByNamedDataValueCalculationPart') {
    const coeff = getDv(part.mDataValue);
    if (coeff === undefined) return null;
    return {
      kind: 'ratio',
      coeffPct: coeff * 100,
      stat: itemStatLabel(part.mStat, part.mStatFormula, t)
    };
  }
  if (
    t === 'StatByCoefficientCalculationPart' ||
    t === 'AbilityResourceByCoefficientCalculationPart'
  ) {
    const coeff = Number(part.mCoefficient ?? 0);
    return {
      kind: 'ratio',
      coeffPct: coeff * 100,
      stat: itemStatLabel(part.mStat, part.mStatFormula, t)
    };
  }
  if (t === 'StatBySubPartCalculationPart') {
    const sub = evalItemPart(part.mSubpart, dvMap, true);
    if (!sub || sub.kind !== 'range') return null;
    return {
      kind: 'ratioRange',
      minPct: sub.min,
      maxPct: sub.max,
      stat: itemStatLabel(part.mStat, part.mStatFormula, t)
    };
  }
  return null;
}

function evalItemCalcTerms(calcName, itemBin, dvMap, depth = 0) {
  if (depth > 4) return null;
  const calcs = itemBin?.mItemCalculations ?? {};
  const targetLower = String(calcName).toLowerCase();
  const targetHash = fnv1aHash(targetLower);
  const entryKey = Object.keys(calcs).find((k) => {
    const kl = k.toLowerCase();
    return kl === targetLower || kl === targetHash;
  });
  const calc = entryKey ? calcs[entryKey] : null;
  if (!calc) return null;

  if (calc.__type === 'GameCalculationConditional') {
    const defTerms = calc.mDefaultGameCalculation
      ? evalItemCalcTerms(calc.mDefaultGameCalculation, itemBin, dvMap, depth + 1)
      : null;
    const condTerms = calc.mConditionalGameCalculation
      ? evalItemCalcTerms(calc.mConditionalGameCalculation, itemBin, dvMap, depth + 1)
      : null;
    if (defTerms && condTerms) return { kind: 'split', melee: defTerms, ranged: condTerms };
    return defTerms ?? condTerms;
  }

  if (calc.__type === 'GameCalculationModified' && calc.mModifiedGameCalculation) {
    const inner = evalItemCalcTerms(calc.mModifiedGameCalculation, itemBin, dvMap, depth + 1);
    const mp = evalItemPart(calc.mMultiplier, dvMap, false);
    if (!inner || !mp || mp.kind !== 'range') return null;
    const k = mp.min;
    const scaleTerms = (terms) => ({
      ...terms,
      parts: terms.parts.map((p) => {
        if (p.kind === 'range') return { ...p, min: p.min * k, max: p.max * k };
        if (p.kind === 'ratio') return { ...p, coeffPct: p.coeffPct * k };
        if (p.kind === 'ratioRange') return { ...p, minPct: p.minPct * k, maxPct: p.maxPct * k };
        return p;
      })
    });
    if (inner.kind === 'split') {
      return { kind: 'split', melee: scaleTerms(inner.melee), ranged: scaleTerms(inner.ranged) };
    }
    return scaleTerms(inner);
  }

  const asPct = Boolean(calc.mDisplayAsPercent);
  const precision = calc.mPrecision ?? 1;
  const parts = [];
  for (const fp of calc.mFormulaParts ?? []) {
    const r = evalItemPart(fp, dvMap, asPct);
    if (!r) return null;
    parts.push(r);
  }
  if (parts.length === 0) return null;

  let multVal = 1;
  if (calc.mMultiplier) {
    const mp = evalItemPart(calc.mMultiplier, dvMap, false);
    if (!mp || mp.kind !== 'range') return null;
    multVal = mp.min;
  }

  let rangedMult = null;
  if (calc.mRangedMultiplier) {
    const rp = evalItemPart(calc.mRangedMultiplier, dvMap, false);
    if (rp?.kind === 'range') rangedMult = rp.min;
  }

  const scaledParts = parts.map((p) => {
    if (p.kind === 'range') return { ...p, min: p.min * multVal, max: p.max * multVal };
    if (p.kind === 'ratio') return { ...p, coeffPct: p.coeffPct * multVal };
    if (p.kind === 'ratioRange') {
      return { ...p, minPct: p.minPct * multVal, maxPct: p.maxPct * multVal };
    }
    return p;
  });

  return { kind: 'terms', parts: scaledParts, precision, rangedMult };
}

function renderItemRange(min, max, isPct, precision = 1) {
  const sfx = isPct ? '%' : '';
  if (Math.abs(min - max) < 1e-4) return `${formatNumberPrecision(min, precision)}${sfx}`;
  return `${formatNumberPrecision(min, precision)}–${formatNumberPrecision(max, precision)}${sfx}`;
}

function renderItemTerms(termsObj) {
  if (!termsObj) return undefined;
  if (termsObj.kind === 'split') {
    const m = renderItemTerms(termsObj.melee);
    const r = renderItemTerms(termsObj.ranged);
    if (m && r && m !== r) return `${m} / ${r}`;
    return m ?? r;
  }

  const { parts, precision, rangedMult } = termsObj;
  const fmtOne = (scale) => {
    const bases = [];
    const ratios = [];
    for (const p of parts) {
      if (p.kind === 'range') {
        bases.push(renderItemRange(p.min * scale, p.max * scale, p.isPct, precision));
      } else if (p.kind === 'ratio') {
        ratios.push(`${formatNumberPrecision(p.coeffPct * scale, precision)}% ${p.stat}`);
      } else if (p.kind === 'ratioRange') {
        ratios.push(
          `${renderItemRange(p.minPct * scale, p.maxPct * scale, true, precision)} ${p.stat}`
        );
      }
    }
    if (bases.length > 0 && ratios.length > 0) {
      return `${bases.join(' + ')} (+${ratios.join(' + ')})`;
    }
    if (bases.length > 0) return bases.join(' + ');
    if (ratios.length > 0) return ratios.join(' + ');
    return undefined;
  };

  const meleeStr = fmtOne(1);
  if (rangedMult !== null && Math.abs(rangedMult - 1) > 1e-3) {
    const rangedStr = fmtOne(rangedMult);
    if (meleeStr && rangedStr && meleeStr !== rangedStr) {
      return `${meleeStr} (${rangedStr} ranged)`;
    }
  }
  return meleeStr;
}

function resolveItemExpr(rawExpr, itemBin, dvMap) {
  const cleaned = rawExpr.trim();
  const multMatch = cleaned.match(/^([A-Za-z0-9_{}]+)(?:\s*\*\s*(-?[0-9.]+))?$/);
  if (!multMatch) return undefined;
  const varName = multMatch[1];
  const lower = varName.toLowerCase();
  const hash = fnv1aHash(lower);
  const mult = multMatch[2] ? Number(multMatch[2]) : 1;

  if (dvMap.has(lower)) return formatNumberPrecision(dvMap.get(lower) * mult);
  if (dvMap.has(hash)) return formatNumberPrecision(dvMap.get(hash) * mult);

  const strCalcs = itemBin?.StringCalculations ?? {};
  const strKey = Object.keys(strCalcs).find((k) => {
    const kl = k.toLowerCase();
    return kl === lower || kl === hash;
  });
  if (strKey) {
    const sc = strCalcs[strKey];
    const resolveSub = (tpl) =>
      String(tpl ?? '').replace(
        /@([^@]+)@/g,
        (_m, sub) => resolveItemExpr(sub, itemBin, dvMap) ?? ''
      );
    const melee = resolveSub(sc.MeleeResult);
    const ranged = resolveSub(sc.RangedResult);
    if (melee && ranged && melee !== ranged) return `${melee} / ${ranged}`;
    if (melee) return melee;
  }

  return renderItemTerms(evalItemCalcTerms(varName, itemBin, dvMap));
}

/**
 * Resolve an item's full multi-line tooltip using DDragon `<stats>` + CommunityDragon
 * `items.cdtb.bin.json` (with ARAM `DataValuesModeOverride`), falling back to DDragon HTML.
 */
export function resolveCdragonItemTooltip(id, ddragonItem, itemsBin, stringMap) {
  const statsMatch = String(ddragonItem?.description ?? '').match(/<stats>([\s\S]*?)<\/stats>/i);
  const statsHtml = statsMatch ? `<stats>${statsMatch[1]}</stats>` : '';

  const itemBin = itemsBin?.[`Items/${id}`] ?? itemsBin?.[`Items/${Number(id) % 10000}`];
  if (itemBin && stringMap) {
    const dvMap = buildItemDataValueMap(itemBin);
    const genKey = String(
      itemBin?.mItemDataClient?.mDescription ?? `GeneratedTip_Item_${id}_Description`
    ).toLowerCase();
    const genDesc = stringMap.get(genKey);
    if (genDesc) {
      const sections = [...genDesc.matchAll(/<section>([\s\S]*?)<\/section>/gi)].map((m) =>
        m[1].trim()
      );
      const bodySections = sections.slice(2).filter((sec) => sec && !/^<flavorText>/i.test(sec));
      const rawBody = bodySections.join('<br><br>');

      if (!rawBody && statsHtml) {
        return formatItemDescription(statsHtml, ddragonItem?.plaintext);
      }

      if (rawBody) {
        // Strip live in-game buff tracker parentheticals like `(@f1@)` or `(<healing>@f2@</healing>)`.
        let text = rawBody.replace(/\s*\((?:<[^>]+>|\s)*@f\d+@(?:<[^>]+>|\s)*\)/gi, '');

        for (let pass = 0; pass < 3; pass++) {
          text = text.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_m, rawKey) => {
            const key = rawKey.trim().toLowerCase();
            if (key === 'item_cooldown') {
              const cd =
                dvMap.get('cooldown') ??
                dvMap.get('itemcooldown') ??
                dvMap.get('pertargetcooldown');
              return cd && cd > 0 ? `(${formatNumberPrecision(cd)}s)` : '';
            }
            if (key === 'item_manacost') return '';
            const splitMatch = key.match(
              /^item_melee_ranged_split(?:_dynamic)?(?:_([b-d]))?$/
            );
            if (splitMatch) {
              const sfx = (splitMatch[1] ?? '').toLowerCase();
              if (!sfx) {
                const m = dvMap.get('meleevalue');
                const r = dvMap.get('rangedvalue');
                if (m !== undefined && r !== undefined) {
                  return `${formatNumberPrecision(m * 100)}% / ${formatNumberPrecision(r * 100)}%`;
                }
              } else {
                const m = dvMap.get(`meleeitemcalcvalue${sfx}`);
                const r = dvMap.get(`rangeditemcalcvalue${sfx}`);
                if (m !== undefined && r !== undefined) {
                  return m !== r
                    ? `${formatNumberPrecision(m)} / ${formatNumberPrecision(r)}`
                    : formatNumberPrecision(m);
                }
              }
            }
            return stringMap.get(key) ?? '';
          });
        }

        let hasUnresolved = false;
        text = text.replace(/@([^@]+)@/g, (_m, expr) => {
          const val = resolveItemExpr(expr, itemBin, dvMap);
          if (val === undefined || val === '') {
            hasUnresolved = true;
            return '';
          }
          return val;
        });

        if (!hasUnresolved) {
          const combined = statsHtml ? `${statsHtml}<br><br>${text}` : text;
          const formatted = formatItemDescription(combined, ddragonItem?.plaintext);
          if (formatted) return formatted;
        }
      }
    }
  }

  return formatItemDescription(ddragonItem?.description, ddragonItem?.plaintext);
}

function mapCdragonTier(rarity) {
  if (rarity === 2 || rarity === 'kPrismatic' || rarity === 'Prismatic') return 'Prismatic';
  if (rarity === 1 || rarity === 'kGold' || rarity === 'Gold') return 'Gold';
  return 'Silver';
}

function formatNumber(num) {
  if (!Number.isFinite(num)) return '';
  const rounded = Math.abs(num - Math.round(num)) < 1e-4 ? Math.round(num) : Number(num.toFixed(1));
  return String(rounded);
}

/** Resolve CommunityDragon stringtable templates and RootSpell `@Var@` placeholders. */
function resolveKiwiTooltip(rawTemplate, stringMap, spellDataMap) {
  if (!rawTemplate) return '';
  let text = String(rawTemplate);

  // Expand nested `{{StringTableKey}}` references up to 2 levels deep.
  for (let pass = 0; pass < 2; pass++) {
    text = text.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_match, rawKey) => {
      const key = rawKey.trim();
      if (/^spellname$/i.test(key)) return 'your ability';
      const resolved = stringMap.get(key.toLowerCase());
      return resolved !== undefined ? resolved : key.replace(/_/g, ' ');
    });
  }

  // Resolve `@Var@`, `@Var*100@`, `@spell.Name:Var*100@` against RootSpell DataValues.
  text = text.replace(/@([^@]+)@/g, (_match, expr) => {
    const cleaned = expr.trim();
    const multMatch = cleaned.match(/^(?:spell\.[^:]+:)?([A-Za-z0-9_]+)(?:\s*\*\s*([0-9.]+))?$/);
    if (!multMatch) {
      return '';
    }
    const varName = multMatch[1].toLowerCase();
    const mult = multMatch[2] ? Number(multMatch[2]) : 1;
    const baseVal = spellDataMap.get(varName);
    if (baseVal === undefined) {
      return '';
    }
    return formatNumber(baseVal * mult);
  });

  return stripHtml(text)
    .replace(/\s+([.,!?;:])/g, '$1')
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function inferAugmentTags(name, summary, mAugmentTags = 0) {
  const haystack = `${name} ${summary}`.toLowerCase();
  const tags = new Set();
  if ((mAugmentTags & 0x0002) !== 0 || /\b(ability power|ap|magic damage)\b/.test(haystack)) {
    tags.add('ap');
  }
  if ((mAugmentTags & 0x0004) !== 0 || /\b(attack damage|ad|physical damage)\b/.test(haystack)) {
    tags.add('ad');
  }
  if (/\b(attack speed)\b/.test(haystack)) tags.add('attack-speed');
  if (/\b(on-hit|on hit|attacks)\b/.test(haystack)) tags.add('on-hit');
  if (/\b(crit|critical)\b/.test(haystack)) tags.add('crit');
  if (/\b(ability haste|cooldown)\b/.test(haystack)) tags.add('ability-haste');
  if (/\b(burn|damage over time|dot)\b/.test(haystack)) tags.add('burn');
  if (
    (mAugmentTags & 0x1800) !== 0 ||
    /\b(heal|healing|shield|shielding)\b/.test(haystack)
  ) {
    tags.add('heal-shield');
  }
  if (
    (mAugmentTags & 0x0010) !== 0 ||
    /\b(immobiliz|stun|root|grounding|taunt|polymorph|knock)\b/.test(haystack)
  ) {
    tags.add('cc');
  }
  if (
    (mAugmentTags & 0x0200) !== 0 ||
    /\b(max health|bonus health|armor|magic resist)\b/.test(haystack)
  ) {
    tags.add('tank');
  }
  if (
    (mAugmentTags & 0x0020) !== 0 ||
    /\b(dash|blink|movement speed|move speed)\b/.test(haystack)
  ) {
    tags.add('dash');
  }
  return Array.from(tags);
}

/**
 * Infer baseline champion capability gates from Riot's `mAugmentTags` bitmask
 * and mechanical tooltip phrasing (also handles brand-new augments on big patches).
 */
function inferAugmentCapabilityGates(id, name, summary, mAugmentTags = 0) {
  const required = new Set();
  const requiredAny = new Set();
  const haystack = `${name} ${summary}`.toLowerCase();

  // 0x0008 = Mana-gated augments (Overflow, Juiced, Mind to Matter, Ocean Soul).
  if (
    (mAugmentTags & 0x0008) !== 0 ||
    /\b(mana costs|of your mana|mana you spend|mana from your items)\b/.test(haystack)
  ) {
    required.add('mana');
  }

  // 0x0010 = Immobilize / Grounding CC augments (exclude Shield-based Bolstered override).
  if (
    id !== 'bolstered' &&
    ((mAugmentTags & 0x0010) !== 0 ||
      /\b(immobilizing|when you immobilize|after immobilizing)\b/.test(haystack))
  ) {
    required.add('immobilize');
  }

  // 0x0080 = Long-range / poke skillshot augments (Skilled Sniper, From Downtown).
  if ((mAugmentTags & 0x0080) !== 0) {
    required.add('ranged-poke');
  }

  // 0x0100 = Ranged basic-attacker augments (Draw Your Sword, Critical Rhythm).
  if ((mAugmentTags & 0x0100) !== 0) {
    required.add('ranged');
  }

  // 0x0400 = Active Ultimate augments (Ultimate Revolution, Fey Magic, Can't Touch This, etc.).
  if ((mAugmentTags & 0x0400) !== 0) {
    required.add('ultimate-active');
  }

  // 0x0800 = Self or Ally Heal/Shield augments (excluding spell-hit quests Pursuit of Power/Haste).
  if (
    (mAugmentTags & 0x0800) !== 0 &&
    !/\bquest:\s*hit enemy champions\b/.test(haystack)
  ) {
    requiredAny.add('heal');
    requiredAny.add('shield');
  }

  // 0x1000 = Enchanter / Ally Heal & Shield augments.
  if ((mAugmentTags & 0x1000) !== 0) {
    if (id === 'sonata' || id === 'protein-shake') {
      requiredAny.add('heal');
      requiredAny.add('shield');
      requiredAny.add('ally-heal-shield');
    } else {
      required.add('ally-heal-shield');
    }
  }

  // 0x0002 = AP-scaling augments (only when tooltip actually scales with or grants Ability Power).
  if ((mAugmentTags & 0x0002) !== 0 && /\bability power\b/.test(haystack)) {
    required.add('ap-scaling');
  }

  // Tooltip-level mechanical fallback for newly added patch augments:
  if (/\b(dash, leap, blink|after a dash or blink|using a dash, blink)\b/.test(haystack)) {
    if (/\bstealth\b/.test(haystack)) {
      requiredAny.add('dash');
      requiredAny.add('stealth');
    } else {
      required.add('dash');
    }
  }
  if (/\byour summons\b/.test(haystack)) {
    required.add('summon');
  }
  if (/\bhealing or shielding alli|used on an ally|shielding an ally\b/.test(haystack)) {
    required.add('ally-heal-shield');
  }
  if (/\bspend channeling\b/.test(haystack)) {
    required.add('channel');
  }

  return {
    requiredCapabilities: Array.from(required),
    requiredAnyCapabilities: Array.from(requiredAny)
  };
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

/** Extract deterministic champion capabilities from CommunityDragon character `.bin.json` files. */
async function syncChampionCapabilities(rawChampions) {
  const cachePath = path.join(RAW_DIR, 'champion-capabilities.json');
  if (OFFLINE || !rawChampions?.data) {
    return readJsonIfExists(cachePath, {});
  }

  const champs = Object.values(rawChampions.data);
  console.log(
    `[sync-data] Extracting spell capabilities for ${champs.length} champions from CommunityDragon (${CDRAGON_BRANCH})...`
  );

  const capabilitiesById = {};
  let cursor = 0;
  let fetched = 0;

  async function worker() {
    while (cursor < champs.length) {
      const champ = champs[cursor++];
      const id = slugify(champ.id || champ.name);
      const binKey = String(champ.id || '').toLowerCase();
      const url = `${CDRAGON_ROOT}/game/data/characters/${binKey}/${binKey}.bin.json`;

      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const bin = await res.json();
        fetched++;

        const caps = new Set();
        const classes = champ.tags ?? [];
        const attackRange = Number(champ.stats?.attackrange ?? 0);
        if (attackRange > 0) {
          caps.add(attackRange <= 300 ? 'melee' : 'ranged');
        }
        if (typeof champ.partype === 'string') {
          caps.add(champ.partype.toLowerCase() === 'mana' ? 'mana' : 'manaless');
        }

        const rootEntryKey = Object.keys(bin).find(
          (k) => k.toLowerCase() === `characters/${binKey}/characterrecords/root`
        );
        const root = rootEntryKey ? bin[rootEntryKey] : null;
        const slotSpellPaths = Array.isArray(root?.spellNames) ? root.spellNames : [];

        // Check Q/W/E/R slot Ability Haste, Signature Spell, and Active Damage/Heal/Shield traits.
        const slotLetters = ['q', 'w', 'e', 'r'];
        for (let slotIdx = 0; slotIdx < 4; slotIdx++) {
          const slot = slotLetters[slotIdx];
          const relPath = slotSpellPaths[slotIdx];
          if (!relPath) continue;
          const fullKey = Object.keys(bin).find(
            (k) => k.toLowerCase() === `characters/${binKey}/spells/${String(relPath).toLowerCase()}`
          );
          const spTags = fullKey ? bin[fullKey]?.mSpell?.mSpellTags ?? [] : [];
          const blocked = spTags.some(
            (t) =>
              t === 'Trait_PassiveSlot' ||
              t === 'Trait_NoCooldown' ||
              t === 'Trait_NotBenefitFromHaste'
          );
          if (slotIdx < 3 && !blocked) {
            caps.add(`${slot}-haste`);
          }
          if (spTags.includes('Trait_SignatureSpell')) {
            caps.add(`sig-${slot}`);
          }
          if (
            spTags.some(
              (t) =>
                t === 'Trait_DamageAbility' ||
                t === 'Trait_ActiveHeal' ||
                t === 'Trait_Shield'
            )
          ) {
            caps.add(`${slot === 'r' ? 'active-r' : `active-${slot}`}`);
          }
        }

        const allSpellTags = new Set();
        let apParts = 0;
        let adParts = 0;
        let hasMissile = false;
        let hasSingleMissile = false;
        let hasLongRangeBasicSpell = false;
        let hasSlow = false;
        let hasSelfAoe = false;

        const basicSlotSet = new Set(
          slotSpellPaths
            .slice(0, 3)
            .filter(Boolean)
            .map((rel) => `characters/${binKey}/spells/${String(rel).toLowerCase()}`)
        );

        for (const [k, v] of Object.entries(bin)) {
          if (!v || v.__type !== 'SpellObject') continue;
          const lowerKey = k.toLowerCase();
          if (!lowerKey.startsWith(`characters/${binKey}/spells/`)) continue;
          const sp = v.mSpell;
          if (!sp) continue;

          const spTags = sp.mSpellTags ?? [];
          for (const t of spTags) {
            allSpellTags.add(t);
          }

          if (sp.mMissileSpec) {
            hasMissile = true;
          }
          if (spTags.includes('Trait_Ranged_StopsFirstHit')) {
            hasSingleMissile = true;
          }

          const isBasicSlot =
            basicSlotSet.has(lowerKey) || !spTags.includes('Trait_Ultimate');
          const castRange = Array.isArray(sp.castRange) ? Math.max(...sp.castRange) : 0;
          if (isBasicSlot && castRange >= 1000 && spTags.includes('Trait_DamageAbility')) {
            hasLongRangeBasicSpell = true;
          }
          if (
            isBasicSlot &&
            spTags.includes('Trait_AoE') &&
            (sp.mTargetingTypeData?.__type === 'SelfAoe' ||
              sp.mTargetingTypeData?.__type === 'Self')
          ) {
            hasSelfAoe = true;
          }

          const calcStr = JSON.stringify(sp.mSpellCalculations ?? {});
          const coeffMatches =
            calcStr.match(/\{[^{}]*StatByCoefficientCalculationPart[^{}]*\}/g) ?? [];
          for (const rawPart of coeffMatches) {
            try {
              const parsed = JSON.parse(rawPart);
              if (parsed.mStat === undefined || parsed.mStat === 0) apParts++;
              if (parsed.mStat === 2) adParts++;
            } catch {
              // Ignore malformed snippet
            }
          }

          const spellStr = JSON.stringify(sp);
          if (/Slow|MoveSpeedMod/i.test(spellStr)) {
            hasSlow = true;
          }
        }

        if (apParts >= 2 || classes.includes('Mage') || classes.includes('Support')) {
          caps.add('ap-scaling');
        }
        if (
          adParts >= 1 ||
          classes.includes('Marksman') ||
          classes.includes('Fighter') ||
          classes.includes('Assassin')
        ) {
          caps.add('ad-scaling');
        }
        if (
          caps.has('melee') ||
          classes.includes('Tank') ||
          classes.includes('Fighter')
        ) {
          caps.add('frontline');
        }
        if (classes.includes('Assassin')) {
          caps.add('assassin-skirmisher');
        }

        const hasAnyTag = (...candidates) => candidates.some((t) => allSpellTags.has(t));

        if (
          hasAnyTag(
            'Trait_ImmobilizingCCSpell',
            'Trait_ImmobilizingCCAbility',
            'Trait_SwapsIntoImmobilizingCCAbility',
            'Trait_KnockBack'
          )
        ) {
          caps.add('immobilize');
        }
        if (hasAnyTag('Trait_KnockBack')) {
          caps.add('knockback');
        }
        if (hasSlow || caps.has('immobilize')) {
          caps.add('slow');
        }
        if (
          hasAnyTag(
            'PositiveEffect_MoveBlock',
            'Trait_PlayerSelectedDashDirection',
            'PositiveEffect_Teleport'
          )
        ) {
          caps.add('dash');
        }
        if (hasAnyTag('Trait_Invisibility', 'Trait_Camouflage')) {
          caps.add('stealth');
        }
        if (hasAnyTag('Trait_ActiveHeal', 'Trait_SelfHeal')) {
          caps.add('heal');
        }
        if (hasAnyTag('Trait_Shield', 'Trait_PassiveShield')) {
          caps.add('shield');
        }
        if (
          classes.includes('Support') &&
          allSpellTags.has('PositiveEffect_Boon') &&
          (caps.has('heal') || caps.has('shield'))
        ) {
          caps.add('ally-heal-shield');
        }
        if (hasAnyTag('Trait_Pet', 'Trait_CreateClone')) {
          caps.add('summon');
        }
        if (hasAnyTag('Trait_ChannelSpell')) {
          caps.add('channel');
        }
        if (hasAnyTag('Trait_CreateTerrain')) {
          caps.add('create-terrain');
        }
        if (allSpellTags.has('Trait_Ultimate')) {
          caps.add('ultimate-active');
        }
        if (
          hasMissile ||
          hasAnyTag('Trait_Ranged_StopsFirstHit', 'Trait_Ranged_Piercing')
        ) {
          caps.add('missile');
        }
        if (hasSingleMissile) {
          caps.add('single-missile');
        }
        if (hasLongRangeBasicSpell) {
          caps.add('ranged-poke');
        }
        if (hasAnyTag('PositiveEffect_EmpowerAttack', 'Trait_AttackReset', 'Trait_Strike')) {
          caps.add('empower-attack');
        }
        if (hasAnyTag('Trait_AttackBuff_Duration', 'Trait_Toggle')) {
          caps.add('duration-buff');
        }
        if (hasSelfAoe) {
          caps.add('self-aoe');
        }

        capabilitiesById[id] = Array.from(caps).sort();
      } catch {
        // Fallback handled gracefully via DDragon + curated overrides
      }
    }
  }

  await Promise.all(Array.from({ length: 16 }, () => worker()));
  if (fetched > 0) {
    await fs.writeFile(cachePath, JSON.stringify(capabilitiesById, null, 2));
    console.log(`[sync-data] Cached capabilities for ${fetched} champions.`);
  } else {
    return readJsonIfExists(cachePath, {});
  }
  return capabilitiesById;
}

/** Fetch and normalize the active ARAM: Mayhem (`KIWI`) augment pool from CommunityDragon. */
async function syncKiwiAugments() {
  const kiwiCachePath = path.join(RAW_DIR, 'kiwi-augments.json');
  if (OFFLINE) {
    const cachedKiwi = await readJsonIfExists(kiwiCachePath, null);
    if (cachedKiwi) return cachedKiwi;
    return readJsonIfExists(path.join(RAW_DIR, 'augments.json'), null);
  }

  try {
    console.log(`[sync-data] Fetching CommunityDragon KIWI augments (${CDRAGON_BRANCH})...`);
    const [kiwiBin, augmentLists, cherryAugments, stringTable] = await Promise.all([
      fetchJson(CDRAGON_KIWI_BIN_URL),
      fetchJson(CDRAGON_AUGMENT_LISTS_URL),
      fetchJson(CDRAGON_CHERRY_AUGMENTS_URL),
      fetchJson(CDRAGON_STRINGTABLE_URL)
    ]);

    const entries = stringTable?.entries ?? stringTable ?? {};
    const stringMap = new Map();
    for (const [k, v] of Object.entries(entries)) {
      stringMap.set(k.toLowerCase(), String(v));
    }

    const cherryByApi = new Map();
    for (const item of Array.isArray(cherryAugments) ? cherryAugments : []) {
      if (item?.augmentNameId) {
        cherryByApi.set(String(item.augmentNameId).toLowerCase(), item);
      }
    }

    const kiwiMode = (Array.isArray(augmentLists) ? augmentLists : []).find(
      (entry) => entry?.modeName === 'KIWI'
    );
    const gohPentakillKeys = Object.keys(kiwiBin).filter(
      (k) =>
        kiwiBin[k]?.__type === 'AugmentData' &&
        String(kiwiBin[k]?.AugmentNameId ?? '').startsWith('GoH_PentakillAug_') &&
        kiwiBin[k]?.AugmentNameId !== 'GoH_PentakillAug_Generic'
    );
    const activePaths = Array.from(
      new Set([
        ...(kiwiMode?.augmentList ??
          Object.keys(kiwiBin).filter((k) => kiwiBin[k]?.__type === 'AugmentData')),
        ...gohPentakillKeys
      ])
    );

    const normalizedAugments = [];
    for (const augPath of activePaths) {
      const augData = kiwiBin[augPath];
      if (!augData || augData.__type !== 'AugmentData') continue;
      if (augData.Enabled === false) continue;

      const apiName = String(augData.AugmentNameId || augPath.split('/').pop() || '');
      if (!apiName || apiName === 'GoH_PentakillAug_Generic') continue;

      const stem = apiName.replace(/^ARAM_/i, '').toLowerCase();
      const cherryMeta = cherryByApi.get(apiName.toLowerCase()) ?? cherryByApi.get(stem);

      const rawName =
        stringMap.get(String(augData.NameTra ?? '').toLowerCase()) ||
        cherryMeta?.nameTRA ||
        stringMap.get(`kiwi_${apiName.toLowerCase()}_name`) ||
        stringMap.get(`cherry_${stem}_name`) ||
        '';
      const name = stripHtml(rawName);
      if (!name) continue;

      // Extract DataValues from RootSpell (and AdditionalSpells) for tooltip placeholder resolution.
      const spellDataMap = new Map();
      const spellKeys = [augData.RootSpell, ...(augData.AdditionalSpells ?? [])].filter(Boolean);
      for (const spKey of spellKeys) {
        const spObj = kiwiBin[spKey];
        for (const dv of spObj?.mSpell?.DataValues ?? []) {
          if (dv?.name && Array.isArray(dv.values) && dv.values.length > 0) {
            const key = String(dv.name).toLowerCase();
            if (!spellDataMap.has(key)) {
              spellDataMap.set(key, Number(dv.values[0]));
            }
          }
        }
      }

      const rawDescTemplate =
        stringMap.get(String(augData.DescriptionTra ?? '').toLowerCase()) ||
        stringMap.get(String(augData.AugmentTooltipTra ?? '').toLowerCase()) ||
        stringMap.get(`kiwi_${stem}_summary`) ||
        stringMap.get(`kiwi_${stem}_tooltip`) ||
        stringMap.get(`cherry_${stem}_summary`) ||
        stringMap.get(`cherry_${stem}_tooltip`) ||
        cherryMeta?.summaryDescription ||
        '';

      const desc = resolveKiwiTooltip(rawDescTemplate, stringMap, spellDataMap);

      const rawTexIcon = augData.AugmentSmallIconPath || augData.AugmentLargeIconPath || '';
      const iconSmall = rawTexIcon
        ? String(rawTexIcon).replace(/\.tex$/i, '.png').toLowerCase()
        : '';

      normalizedAugments.push({
        id: augData.AugmentPlatformId ?? cherryMeta?.id ?? 0,
        apiName,
        name,
        rarity: augData.rarity ?? cherryMeta?.rarity ?? 0,
        desc,
        iconSmall,
        mAugmentTags: Number(augData.mAugmentTags ?? 0),
        mBuildTags: Number(augData.mBuildTags ?? 0),
        isAbilityAugment: Boolean(augData.IsAbilityAugment),
        isEvent: apiName.startsWith('GoH_')
      });
    }

    const payload = {
      mode: 'KIWI',
      branch: CDRAGON_BRANCH,
      augments: normalizedAugments
    };
    await fs.writeFile(kiwiCachePath, JSON.stringify(payload, null, 2));
    console.log(`[sync-data] Cached ${normalizedAugments.length} active KIWI augments.`);
    return payload;
  } catch (err) {
    console.warn(`[sync-data] KIWI CDragon fetch failed (${err.message}); falling back to cache.`);
    const cachedKiwi = await readJsonIfExists(kiwiCachePath, null);
    if (cachedKiwi) return cachedKiwi;
    return readJsonIfExists(path.join(RAW_DIR, 'augments.json'), null);
  }
}

/**
 * Sync pure boolean per-champion augment rollability (`true`/`false` only — zero win/pick rates)
 * from `czgreat/aramhex-data` into `data/curated/availability.json`.
 */
async function syncAramhexAvailability(rawChampions, rawAugments, patch) {
  const availabilityPath = path.join(CURATED_DIR, 'availability.json');
  const fallback = {
    $schema: 'mayhem-aide/curated-availability/v1',
    patch: 'unknown',
    trackedAugments: [],
    champions: {}
  };

  if (OFFLINE || SKIP_ARAMHEX || !rawChampions?.data || !Array.isArray(rawAugments?.augments)) {
    return readJsonIfExists(availabilityPath, fallback);
  }

  try {
    const cleanPatch = String(patch ?? '').replace(/-pbe$/, '');
    const majorMinor = cleanPatch.split('.').slice(0, 2).join('.');
    let targetPatch = USE_PBE && majorMinor ? `${majorMinor}-pbe` : majorMinor;

    // Verify target patch exists on GitHub or fall back to latest published patch folder.
    let heroes = null;
    let heroAugments = null;
    try {
      if (targetPatch) {
        [heroes, heroAugments] = await Promise.all([
          fetchJson(`${ARAMHEX_RAW_BASE}/patches/${targetPatch}/normal/heroes.json`),
          fetchJson(`${ARAMHEX_RAW_BASE}/patches/${targetPatch}/normal/hero_augments.json`)
        ]);
      }
    } catch {
      const dirs = await fetchJson(ARAMHEX_API_PATCHES_URL);
      const candidates = (Array.isArray(dirs) ? dirs : [])
        .map((d) => String(d?.name ?? ''))
        .filter((name) => /^\d+\.\d+$/.test(name))
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      targetPatch = candidates.at(-1) ?? '';
      if (!targetPatch) {
        throw new Error('No valid patch directories found in aramhex-data');
      }
      [heroes, heroAugments] = await Promise.all([
        fetchJson(`${ARAMHEX_RAW_BASE}/patches/${targetPatch}/normal/heroes.json`),
        fetchJson(`${ARAMHEX_RAW_BASE}/patches/${targetPatch}/normal/hero_augments.json`)
      ]);
    }

    const champSlugByHeroId = new Map();
    for (const champ of Object.values(rawChampions.data)) {
      if (champ?.key) {
        champSlugByHeroId.set(String(champ.key), slugify(champ.id || champ.name));
      }
    }

    const augSlugByPlatformId = new Map();
    const trackedAugmentsSet = new Set();
    for (const aug of rawAugments.augments) {
      const pid = Number(aug?.id ?? 0);
      const augSlug = slugify(aug?.name);
      if (pid > 0 && augSlug) {
        augSlugByPlatformId.set(String(pid), augSlug);
        trackedAugmentsSet.add(augSlug);
      }
    }

    const champions = {};
    for (const [heroId, champSlug] of [...champSlugByHeroId.entries()].sort((a, b) =>
      a[1].localeCompare(b[1])
    )) {
      const heroGames = Number(heroes?.[heroId]?.games ?? 0);
      const augStatsMap = heroAugments?.[heroId] ?? {};
      // 0.02% pick-rate floor strips 1-2 game Transmute: Chaos flukes while keeping 100% of real rolls.
      const minGamesFloor = Math.max(10, Math.floor(heroGames * 0.0002));
      const validSlugs = new Set();
      for (const [pid, stat] of Object.entries(augStatsMap)) {
        const augSlug = augSlugByPlatformId.get(String(pid));
        if (!augSlug) continue;
        if (Number(stat?.games ?? 0) >= minGamesFloor) {
          validSlugs.add(augSlug);
        }
      }
      champions[champSlug] = Array.from(validSlugs).sort();
    }

    const availabilityPayload = {
      $schema: 'mayhem-aide/curated-availability/v1',
      patch: targetPatch,
      trackedAugments: Array.from(trackedAugmentsSet).sort(),
      champions
    };

    await fs.writeFile(availabilityPath, JSON.stringify(availabilityPayload, null, 2));
    console.log(
      `[sync-data] Updated data/curated/availability.json from patch ${targetPatch} (${Object.keys(champions).length} champions, ${availabilityPayload.trackedAugments.length} tracked augments).`
    );
    return availabilityPayload;
  } catch (err) {
    console.warn(
      `[sync-data] Availability matrix sync skipped (${err.message}); using local data/curated/availability.json.`
    );
    return readJsonIfExists(availabilityPath, fallback);
  }
}

/**
 * Sync empirical ordered item builds (boots + ordered 1->2->3 core path + 4->5 core + 3 situational)
 * from `czgreat/aramhex-data` (`core_builds.json` + `hero_items.json`) into `data/raw/aramhex-builds.json`.
 */
async function syncAramhexBuilds(rawChampions, items, patch) {
  const rawBuildsPath = path.join(RAW_DIR, 'aramhex-builds.json');
  const fallback = { patch: 'unknown', builds: {} };

  if (OFFLINE || SKIP_ARAMHEX || !rawChampions?.data || !Array.isArray(items)) {
    return readJsonIfExists(rawBuildsPath, fallback);
  }

  try {
    const cleanPatch = String(patch ?? '').replace(/-pbe$/, '');
    const majorMinor = cleanPatch.split('.').slice(0, 2).join('.');
    let targetPatch = USE_PBE && majorMinor ? `${majorMinor}-pbe` : majorMinor;

    let coreBuildsByHero = null;
    let heroItemsByHero = null;
    try {
      if (targetPatch) {
        [coreBuildsByHero, heroItemsByHero] = await Promise.all([
          fetchJson(`${ARAMHEX_RAW_BASE}/patches/${targetPatch}/normal/core_builds.json`),
          fetchJson(`${ARAMHEX_RAW_BASE}/patches/${targetPatch}/normal/hero_items.json`)
        ]);
      }
    } catch {
      const dirs = await fetchJson(ARAMHEX_API_PATCHES_URL);
      const candidates = (Array.isArray(dirs) ? dirs : [])
        .map((d) => String(d?.name ?? ''))
        .filter((name) => /^\d+\.\d+$/.test(name))
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      targetPatch = candidates.at(-1) ?? '';
      if (!targetPatch) {
        throw new Error('No valid patch directories found in aramhex-data');
      }
      [coreBuildsByHero, heroItemsByHero] = await Promise.all([
        fetchJson(`${ARAMHEX_RAW_BASE}/patches/${targetPatch}/normal/core_builds.json`),
        fetchJson(`${ARAMHEX_RAW_BASE}/patches/${targetPatch}/normal/hero_items.json`)
      ]);
    }

    const itemById = new Map(items.map((it) => [String(it.id), it]));
    const isValidBoot = (id) => {
      const it = itemById.get(String(id));
      return Boolean(it && it.is_boots && it.is_completed && it.purchasable && it.gold_total >= 900);
    };
    const isValidCoreItem = (id) => {
      const it = itemById.get(String(id));
      return Boolean(
        it &&
          it.is_completed &&
          !it.is_boots &&
          !it.is_starter &&
          it.purchasable &&
          it.gold_total >= 2000 &&
          !(it.tags ?? []).some((t) => t === 'consumable' || t === 'trinket')
      );
    };

    const scoreItemStat = (stat) => {
      const games = Number(stat?.games ?? 0);
      const wr = Number(stat?.win_rate ?? 0.5);
      const lowSamplePenalty = stat?.low_sample ? -25 : 0;
      return Math.log10(Math.max(1, games)) * 8 + (wr - 0.5) * 100 + lowSamplePenalty;
    };

    const scoreCorePath = (entry) => {
      const games = Number(entry?.games ?? 0);
      const wr = Number(entry?.win ?? 0.5);
      const pick = Number(entry?.pick ?? 0);
      return pick * 120 + Math.log10(Math.max(1, games)) * 6 + (wr - 0.5) * 80;
    };

    const champSlugByHeroId = new Map();
    for (const champ of Object.values(rawChampions.data)) {
      if (champ?.key) {
        champSlugByHeroId.set(String(champ.key), slugify(champ.id || champ.name));
      }
    }

    const builds = {};
    for (const [heroId, champSlug] of [...champSlugByHeroId.entries()].sort((a, b) =>
      a[1].localeCompare(b[1])
    )) {
      const heroItems = heroItemsByHero?.[heroId] ?? {};
      const corePaths = Array.isArray(coreBuildsByHero?.[heroId]) ? coreBuildsByHero[heroId] : [];

      // 1. Best boots from hero_items.json
      const bootCandidates = Object.entries(heroItems)
        .filter(([id, stat]) => isValidBoot(id) && Number(stat?.games ?? 0) > 0)
        .sort((a, b) => scoreItemStat(b[1]) - scoreItemStat(a[1]));
      const boots = bootCandidates[0]?.[0] ?? null;

      // 2. Best ordered 3-item core path from core_builds.json
      const validPaths = corePaths
        .filter(
          (p) =>
            p?.ordered &&
            Array.isArray(p.items) &&
            p.items.length >= 3 &&
            p.items.slice(0, 3).every((id) => isValidCoreItem(id))
        )
        .sort((a, b) => scoreCorePath(b) - scoreCorePath(a));

      const core = [];
      const usedNames = new Set();
      const pushUnique = (id, target) => {
        const it = itemById.get(String(id));
        if (!it) return false;
        const nameKey = slugify(it.name);
        if (usedNames.has(nameKey)) return false;
        usedNames.add(nameKey);
        target.push(String(id));
        return true;
      };

      const topPath = validPaths[0] ?? null;
      if (topPath) {
        for (const id of topPath.items.slice(0, 3)) {
          pushUnique(id, core);
        }
      }

      // 3. Fill remaining core slots (up to 5) + 3 situational slots from hero_items.json
      const itemCandidates = Object.entries(heroItems)
        .filter(([id, stat]) => isValidCoreItem(id) && Number(stat?.games ?? 0) > 0)
        .sort((a, b) => scoreItemStat(b[1]) - scoreItemStat(a[1]));

      const situational = [];
      for (const [id] of itemCandidates) {
        if (core.length < 5) {
          pushUnique(id, core);
        } else if (situational.length < 3) {
          pushUnique(id, situational);
        } else {
          break;
        }
      }

      if (boots || core.length > 0) {
        builds[champSlug] = {
          boots,
          core,
          situational,
          note: topPath
            ? `Patch ${targetPatch} match data (${Number(topPath.games ?? 0).toLocaleString()} games)`
            : `Patch ${targetPatch} match data`
        };
      }
    }

    const payload = { patch: targetPatch, builds };
    await fs.writeFile(rawBuildsPath, JSON.stringify(payload, null, 2));
    console.log(
      `[sync-data] Updated data/raw/aramhex-builds.json from patch ${targetPatch} (${Object.keys(builds).length} champions).`
    );
    return payload;
  } catch (err) {
    console.warn(
      `[sync-data] Empirical builds sync skipped (${err.message}); using local data/raw/aramhex-builds.json.`
    );
    return readJsonIfExists(rawBuildsPath, fallback);
  }
}

async function syncCdragonItemTooltips(rawItems) {
  const cachePath = path.join(RAW_DIR, 'item-tooltips.json');
  if (OFFLINE || !rawItems?.data) {
    return readJsonIfExists(cachePath, {});
  }

  try {
    console.log(`[sync-data] Resolving CommunityDragon ARAM item tooltips (${CDRAGON_BRANCH})...`);
    const [itemsBin, stringTable] = await Promise.all([
      fetchJson(CDRAGON_ITEMS_BIN_URL),
      fetchJson(CDRAGON_STRINGTABLE_URL)
    ]);

    const entries = stringTable?.entries ?? stringTable ?? {};
    const stringMap = new Map();
    for (const [k, v] of Object.entries(entries)) {
      stringMap.set(k.toLowerCase(), String(v));
    }

    const tooltipsById = {};
    for (const [rawId, item] of Object.entries(rawItems.data)) {
      const id = String(rawId);
      const resolved = resolveCdragonItemTooltip(id, item, itemsBin, stringMap);
      if (resolved) {
        tooltipsById[id] = resolved;
      }
    }

    await fs.writeFile(cachePath, JSON.stringify(tooltipsById, null, 2));
    console.log(
      `[sync-data] Cached resolved tooltips for ${Object.keys(tooltipsById).length} items.`
    );
    return tooltipsById;
  } catch (err) {
    console.warn(
      `[sync-data] CommunityDragon item tooltips fetch failed (${err.message}); falling back to cache/DDragon.`
    );
    return readJsonIfExists(cachePath, {});
  }
}

async function syncRawData() {
  await fs.mkdir(RAW_DIR, { recursive: true });

  if (OFFLINE) {
    console.log('[sync-data] Offline mode: using cached data/raw/*.json');
    const rawChampions = await readJsonIfExists(path.join(RAW_DIR, 'champions.json'), null);
    const rawAugments = await syncKiwiAugments();
    const rawItems = await readJsonIfExists(path.join(RAW_DIR, 'items.json'), null);
    const rawItemTooltips = await syncCdragonItemTooltips(rawItems);
    const rawCapabilities = await syncChampionCapabilities(rawChampions);
    return {
      patch: 'offline',
      rawChampions,
      rawAugments,
      rawItems,
      rawItemTooltips,
      rawCapabilities
    };
  }

  let patch = 'unknown';
  let rawChampions = null;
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

  const [rawAugments, rawCapabilities, rawItemTooltips] = await Promise.all([
    syncKiwiAugments(),
    syncChampionCapabilities(rawChampions),
    syncCdragonItemTooltips(rawItems)
  ]);

  return {
    patch: USE_PBE ? `${patch}-pbe` : patch,
    rawChampions,
    rawAugments,
    rawItems,
    rawItemTooltips,
    rawCapabilities
  };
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

function buildChampions(rawChampions, rawCapabilities, curatedChampions, patch, iconTasks) {
  const curatedMap = curatedChampions?.champions ?? {};
  const byId = new Map();
  const cleanPatch = String(patch ?? '').replace(/-pbe$/, '');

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
      if (champ.image?.full && cleanPatch && cleanPatch !== 'unknown' && cleanPatch !== 'offline') {
        iconTasks.push({
          iconKey,
          url: `https://ddragon.leagueoflegends.com/cdn/${cleanPatch}/img/champion/${champ.image.full}`
        });
      } else {
        iconTasks.push({ iconKey, url: '' });
      }

      const capabilities = new Set(rawCapabilities?.[id] ?? []);
      const attackRange = Number(champ.stats?.attackrange ?? 0);
      if (attackRange > 0 && !capabilities.has('melee') && !capabilities.has('ranged')) {
        capabilities.add(attackRange <= 300 ? 'melee' : 'ranged');
      }
      if (typeof champ.partype === 'string' && !capabilities.has('mana') && !capabilities.has('manaless')) {
        capabilities.add(champ.partype.toLowerCase() === 'mana' ? 'mana' : 'manaless');
      }
      for (const cap of curated?.capabilities ?? []) {
        capabilities.add(cap);
      }
      for (const rem of curated?.removeCapabilities ?? []) {
        capabilities.delete(rem);
      }

      byId.set(id, {
        id,
        name: champ.name,
        icon: iconKey,
        preferred_tags: curated?.preferredTags ?? Array.from(baseTags),
        anti_synergy_tags: curated?.antiSynergyTags ?? [],
        capabilities: Array.from(capabilities).sort()
      });
    }
  }

  // Ensure any curated-only champions are included even if raw cache is empty.
  for (const [id, curated] of Object.entries(curatedMap)) {
    if (!byId.has(id)) {
      const iconKey = `champions/${id}.png`;
      iconTasks.push({ iconKey, url: '' });
      const caps = new Set(curated.capabilities ?? []);
      for (const rem of curated.removeCapabilities ?? []) {
        caps.delete(rem);
      }
      byId.set(id, {
        id,
        name: id.charAt(0).toUpperCase() + id.slice(1),
        icon: iconKey,
        preferred_tags: curated.preferredTags ?? [],
        anti_synergy_tags: curated.antiSynergyTags ?? [],
        capabilities: Array.from(caps).sort()
      });
    }
  }

  return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name));
}

function buildAugments(rawAugments, curatedAugments, availabilityMatrix, iconTasks) {
  const curatedMap = curatedAugments?.augments ?? {};
  const byId = new Map();
  const isKiwiPool = rawAugments?.mode === 'KIWI';

  const trackedSet = new Set(availabilityMatrix?.trackedAugments ?? []);
  const allowedChampsByAug = new Map();
  for (const [champSlug, validList] of Object.entries(availabilityMatrix?.champions ?? {})) {
    for (const augSlug of Array.isArray(validList) ? validList : []) {
      if (!allowedChampsByAug.has(augSlug)) {
        allowedChampsByAug.set(augSlug, []);
      }
      allowedChampsByAug.get(augSlug).push(champSlug);
    }
  }

  const rawList = Array.isArray(rawAugments?.augments) ? rawAugments.augments : [];
  for (const aug of rawList) {
    if (!aug?.name) continue;
    const id = slugify(aug.idSlug || aug.name);
    const tier = mapCdragonTier(aug.rarity);
    const summary = stripHtml(aug.desc || aug.tooltip || '');
    const curated = curatedMap[id];

    const iconKey = aug.iconOverride || `augments/${id}.png`;
    if (!aug.iconOverride) {
      const rawIconPath = aug.iconSmall || aug.iconLarge || '';
      const iconUrl = rawIconPath
        ? `${CDRAGON_GAME_BASE}${String(rawIconPath).replace(/^\/+/, '').toLowerCase()}`
        : '';
      iconTasks.push({ iconKey, url: iconUrl });
    }

    const mAugmentTags = Number(aug.mAugmentTags ?? 0);
    const isTrackedInMatrix = trackedSet.has(id);

    let reqCaps = new Set();
    let reqAnyCaps = new Set();
    let allowedChampions = curated?.allowedChampions ?? [];
    let explicitlyDisabled = Boolean(curated?.explicitlyDisabled ?? false);

    if (isTrackedInMatrix) {
      // Exact server-verified per-champion allowlist from `data/curated/availability.json`.
      const matrixAllowed = new Set([
        ...(allowedChampsByAug.get(id) ?? []),
        ...(curated?.allowedChampions ?? [])
      ]);
      for (const exc of curated?.excludedChampions ?? []) {
        matrixAllowed.delete(slugify(exc));
      }
      allowedChampions = Array.from(matrixAllowed).sort();
      if (allowedChampions.length === 0 && !curated?.allowedChampions?.length) {
        explicitlyDisabled = true;
      }
    } else {
      // Patch Day-0 / PBE fallback for brand-new augments not yet in `availability.json`.
      const inferredGates = inferAugmentCapabilityGates(id, aug.name, summary, mAugmentTags);
      reqCaps = new Set([
        ...inferredGates.requiredCapabilities,
        ...(curated?.requiredCapabilities ?? [])
      ]);
      reqAnyCaps = new Set([
        ...inferredGates.requiredAnyCapabilities,
        ...(curated?.requiredAnyCapabilities ?? [])
      ]);
      if (curated?.requiredCapabilities?.length && !curated?.requiredAnyCapabilities?.length) {
        reqAnyCaps.clear();
      }
      if (curated?.requiredAnyCapabilities?.length && !curated?.requiredCapabilities?.length) {
        reqCaps.clear();
      }
    }

    const defaultPower = tier === 'Prismatic' ? 55 : tier === 'Gold' ? 48 : 42;
    byId.set(id, {
      id,
      name: curated?.name ?? aug.name,
      tier: curated?.tier ?? tier,
      icon: iconKey,
      summary: curated?.summary ?? (summary || 'ARAM: Mayhem augment.'),
      base_power: curated?.basePower ?? defaultPower,
      tags: curated?.tags ?? inferAugmentTags(aug.name, summary, mAugmentTags),
      requires: curated?.requires ?? [],
      required_capabilities: Array.from(reqCaps).sort(),
      required_any_capabilities: Array.from(reqAnyCaps).sort(),
      excluded_capabilities: isTrackedInMatrix ? [] : (curated?.excludedCapabilities ?? []),
      allowed_champions: allowedChampions,
      excluded_champions: curated?.excludedChampions ?? [],
      explicitly_disabled: explicitlyDisabled,
      is_event: Boolean(curated?.isEvent ?? aug.isEvent ?? false),
      warnings: curated?.warnings ?? []
    });
  }

  // Only synthesize standalone curated augments when CDragon raw data is completely absent
  // (curated entries without `name` are rule-only overlays for KIWI augments).
  if (!isKiwiPool || rawList.length === 0) {
    for (const [id, curated] of Object.entries(curatedMap)) {
      if (!byId.has(id) && curated.name) {
        const tier = curated.tier ?? 'Gold';
        const defaultPower = tier === 'Prismatic' ? 55 : tier === 'Gold' ? 48 : 42;
        const iconKey = `augments/${id}.png`;
        iconTasks.push({ iconKey, url: '' });
        byId.set(id, {
          id,
          name: curated.name,
          tier,
          icon: iconKey,
          summary: curated.summary ?? '',
          base_power: curated.basePower ?? defaultPower,
          tags: curated.tags ?? [],
          requires: curated.requires ?? [],
          required_capabilities: curated.requiredCapabilities ?? [],
          required_any_capabilities: curated.requiredAnyCapabilities ?? [],
          excluded_capabilities: curated.excludedCapabilities ?? [],
          allowed_champions: curated.allowedChampions ?? [],
          excluded_champions: curated.excludedChampions ?? [],
          warnings: curated.warnings ?? []
        });
      }
    }
  }

  return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name));
}

function buildItems(rawItems, rawItemTooltips, curatedItems, patch, iconTasks) {
  const curatedMap = curatedItems?.items ?? {};
  const excludedSet = new Set((curatedItems?.excludedIds ?? []).map(String));
  const byId = new Map();
  const cleanPatch = String(patch ?? '').replace(/-pbe$/, '');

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
        rawItemTooltips?.[id] ??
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
      if (item.image?.full && cleanPatch && cleanPatch !== 'unknown' && cleanPatch !== 'offline') {
        iconTasks.push({
          iconKey,
          url: `https://ddragon.leagueoflegends.com/cdn/${cleanPatch}/img/item/${item.image.full}`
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

/**
 * Build icon download tasks strictly for the entities already present in `data/bundle.json`
 * without mutating `bundle.json` or hitting GitHub API / heavy item bin tables (ideal for CI).
 */
export function buildIconTasksForBundle(bundle, rawChampions, rawItems, rawAugments, patch) {
  const tasks = [];
  const cleanPatch = String(patch ?? '').replace(/-pbe$/, '');
  const hasValidPatch = Boolean(cleanPatch && cleanPatch !== 'unknown' && cleanPatch !== 'offline');

  const rawChampBySlug = new Map();
  for (const rc of Object.values(rawChampions?.data ?? {})) {
    rawChampBySlug.set(slugify(rc.id || rc.name), rc);
  }

  for (const champ of bundle?.champions ?? []) {
    if (!champ?.icon) continue;
    const rc = rawChampBySlug.get(champ.id);
    const url =
      hasValidPatch && rc?.image?.full
        ? `https://ddragon.leagueoflegends.com/cdn/${cleanPatch}/img/champion/${rc.image.full}`
        : '';
    tasks.push({ iconKey: champ.icon, url });
  }

  const rawAugBySlug = new Map();
  for (const ra of rawAugments?.augments ?? []) {
    if (ra?.name) {
      rawAugBySlug.set(slugify(ra.idSlug || ra.name), ra);
    }
  }

  for (const aug of bundle?.augments ?? []) {
    if (!aug?.icon) continue;
    const ra = rawAugBySlug.get(aug.id);
    const rawIconPath = ra?.iconSmall || ra?.iconLarge || '';
    const url = rawIconPath
      ? `${CDRAGON_GAME_BASE}${String(rawIconPath).replace(/^\/+/, '').toLowerCase()}`
      : '';
    tasks.push({ iconKey: aug.icon, url });
  }

  const rawItemsMap = rawItems?.data ?? {};
  for (const item of bundle?.items ?? []) {
    if (!item?.icon) continue;
    const ri = rawItemsMap[String(item.id)];
    const url =
      hasValidPatch && ri?.image?.full
        ? `https://ddragon.leagueoflegends.com/cdn/${cleanPatch}/img/item/${ri.image.full}`
        : '';
    tasks.push({ iconKey: item.icon, url });
  }

  return tasks;
}

async function syncIconsOnly() {
  const bundle = await readJsonIfExists(BUNDLE_PATH, null);
  if (!bundle) {
    throw new Error('data/bundle.json not found; run `npm run sync:data` first.');
  }

  await fs.mkdir(RAW_DIR, { recursive: true });
  let patch = String(bundle.version ?? '').replace(/-pbe$/, '');
  if (!patch || patch === 'unknown' || patch === 'offline') {
    const versions = await fetchJson(DDRAGON_VERSIONS_URL);
    patch = versions[0] ?? 'unknown';
  }

  console.log(`[sync-data] Syncing icons only for bundle patch ${patch}...`);
  const [rawChampions, rawItems, rawAugments] = await Promise.all([
    OFFLINE
      ? readJsonIfExists(path.join(RAW_DIR, 'champions.json'), null)
      : fetchJson(`https://ddragon.leagueoflegends.com/cdn/${patch}/data/en_US/champion.json`).catch(
          () => readJsonIfExists(path.join(RAW_DIR, 'champions.json'), null)
        ),
    OFFLINE
      ? readJsonIfExists(path.join(RAW_DIR, 'items.json'), null)
      : fetchJson(`https://ddragon.leagueoflegends.com/cdn/${patch}/data/en_US/item.json`).catch(() =>
          readJsonIfExists(path.join(RAW_DIR, 'items.json'), null)
        ),
    syncKiwiAugments()
  ]);

  const iconTasks = buildIconTasksForBundle(bundle, rawChampions, rawItems, rawAugments, patch);
  const availableIcons = await syncIcons(iconTasks);
  console.log(
    `[sync-data] Verified ${availableIcons.size}/${iconTasks.length} bundle icons in assets/icons/.`
  );
}

async function main() {
  if (ICONS_ONLY) {
    await syncIconsOnly();
    return;
  }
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

  const { patch, rawChampions, rawAugments, rawItems, rawItemTooltips, rawCapabilities } =
    await syncRawData();
  const availabilityMatrix = await syncAramhexAvailability(rawChampions, rawAugments, patch);
  const iconTasks = [];
  const champions = buildChampions(
    rawChampions,
    rawCapabilities,
    curatedChampions,
    patch,
    iconTasks
  );
  const augments = buildAugments(rawAugments, curatedAugments, availabilityMatrix, iconTasks);
  const items = buildItems(rawItems, rawItemTooltips, curatedItems, patch, iconTasks);
  const empiricalBuildsData = await syncAramhexBuilds(rawChampions, items, patch);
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
    empirical_builds: empiricalBuildsData.builds ?? {},
    overrides,
    stats: empiricalStats.stats ?? {}
  };

  await fs.writeFile(BUNDLE_PATH, JSON.stringify(bundle, null, 2));
  console.log(
    `[sync-data] Wrote data/bundle.json (${champions.length} champions, ${augments.length} augments, ${items.length} items, ${Object.keys(builds).length} curated builds, ${Object.keys(bundle.empirical_builds).length} empirical builds, ${overrides.length} overrides)`
  );
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  main().catch((err) => {
    console.error('[sync-data] Fatal error:', err);
    process.exit(1);
  });
}
