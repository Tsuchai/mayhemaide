import assert from 'node:assert/strict';
import test from 'node:test';
import { formatItemDescription, resolveCdragonItemTooltip } from './sync-data.mjs';

test('formatItemDescription formats multi-line stats, passives, and punctuation cleanly', () => {
  const blackfireHtml =
    '<mainText><stats><attention>80</attention> Ability Power<br><attention>600</attention> Mana<br><attention>20</attention> Ability Haste</stats><br><br><passive>Baleful Blaze</passive><br>Damaging Abilities deals <magicDamage>bonus magic damage</magicDamage> for 3 seconds.<br><br><passive>Blackfire</passive><br>For each enemy champion, epic and large monster affected by your <passive>Baleful Blaze</passive>, gain <scaleAP>4% Ability Power</scaleAP>. </mainText>';

  assert.equal(
    formatItemDescription(blackfireHtml, ''),
    [
      '80 Ability Power',
      '600 Mana',
      '20 Ability Haste',
      '',
      'Baleful Blaze',
      'Damaging Abilities deals bonus magic damage for 3 seconds.',
      '',
      'Blackfire',
      'For each enemy champion, epic and large monster affected by your Baleful Blaze, gain 4% Ability Power.'
    ].join('\n')
  );
});

test('formatItemDescription preserves <lifeSteal> inline, splits sentence-adjacent <active>, and strips (0s)/flavorText', () => {
  const elixirHtml =
    '%i:activeEffect% <active>Consume</active><br>Grants <scaleAD>30 Attack Damage</scaleAD> and <lifeSteal>12% Physical Vamp</lifeSteal> against champions for 3 minutes.';
  assert.equal(
    formatItemDescription(elixirHtml, ''),
    'Consume\nGrants 30 Attack Damage and 12% Physical Vamp against champions for 3 minutes.'
  );

  const knightsVowHtml =
    '<mainText><stats><attention>200</attention> Health</stats><br><br><passive>Sacrifice</passive><br>Redirect damage from your <attention>Worthy</attention> ally.<active>Pledge</active> (0s)<br>Designate an ally as <attention>Worthy</attention>.<br><br><flavorText>"My shield is yours."</flavorText></mainText>';
  assert.equal(
    formatItemDescription(knightsVowHtml, ''),
    [
      '200 Health',
      '',
      'Sacrifice',
      'Redirect damage from your Worthy ally.',
      '',
      'Pledge',
      'Designate an ally as Worthy.'
    ].join('\n')
  );
});

test('resolveCdragonItemTooltip resolves Cryptbloom cooldown/heal and ARAM DataValuesModeOverride', () => {
  const stringMap = new Map([
    [
      'generatedtip_item_3137_description',
      '<section></section><section><attention>%i:scaleAP% @FlatMagicDamageMod@</attention> Ability Power</section><section><passive>Life from Death</passive> {{ Item_Cooldown }}<br>When a champion that you damaged within @TakedownWindow@ seconds dies, a nova spreads from their corpse that <healing>heals for @TotalHealAmount@</healing>.<br><br></section><section></section><section><flavorText>From death, life.</flavorText></section>'
    ],
    [
      'generatedtip_item_6653_description',
      '<section></section><section></section><section><passive>Torment</passive><br>Damaging Abilities burn enemies for <magicDamage>@BurnPercentHealthDamage*100@% max Health magic damage</magicDamage> per second for @BurnDuration@ seconds.</section>'
    ]
  ]);

  const itemsBin = {
    'Items/3137': {
      mDataValues: [
        { mName: 'BaseHeal', mValue: 100 },
        { mName: 'HealAPRatio', mValue: 0.2 },
        { mName: 'TakedownWindow', mValue: 3 },
        { mName: 'Cooldown', mValue: 60 }
      ],
      mItemCalculations: {
        TotalHealAmount: {
          __type: 'GameCalculation',
          mFormulaParts: [
            { __type: 'NamedDataValueCalculationPart', mDataValue: 'BaseHeal' },
            { __type: 'StatByNamedDataValueCalculationPart', mDataValue: 'HealAPRatio' }
          ]
        }
      },
      mItemDataClient: { mDescription: 'GeneratedTip_Item_3137_Description' }
    },
    'Items/6653': {
      mDataValues: [
        { mName: 'BurnPercentHealthDamage', mValue: 0.02 },
        { mName: 'BurnDuration', mValue: 3 }
      ],
      DataValuesModeOverride: {
        ARAM: {
          DataValues: [{ mName: 'BurnPercentHealthDamage', mValue: 0.018 }]
        }
      },
      mItemDataClient: { mDescription: 'GeneratedTip_Item_6653_Description' }
    }
  };

  const cryptDdragon = {
    plaintext: 'Activate to remove all debuffs and grant massive Move Speed',
    description:
      '<mainText><stats><attention>75</attention> Ability Power<br><attention>30%</attention> Magic Penetration<br><attention>20</attention> Ability Haste</stats><br><br><passive>Life from Death</passive><br>When a champion that you damaged within 3 seconds dies, a nova spreads from their corpse that <healing>heals</healing>.</mainText>'
  };

  assert.equal(
    resolveCdragonItemTooltip('3137', cryptDdragon, itemsBin, stringMap),
    [
      '75 Ability Power',
      '30% Magic Penetration',
      '20 Ability Haste',
      '',
      'Life from Death (60s)',
      'When a champion that you damaged within 3 seconds dies, a nova spreads from their corpse that heals for 100 (+20% AP).'
    ].join('\n')
  );

  const liandryDdragon = {
    plaintext: '',
    description: '<mainText><stats><attention>60</attention> Ability Power<br><attention>300</attention> Health</stats></mainText>'
  };
  assert.equal(
    resolveCdragonItemTooltip('6653', liandryDdragon, itemsBin, stringMap),
    [
      '60 Ability Power',
      '300 Health',
      '',
      'Torment',
      'Damaging Abilities burn enemies for 1.8% max Health magic damage per second for 3 seconds.'
    ].join('\n')
  );
});
