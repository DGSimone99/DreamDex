import type { TeamSet } from '../../src/engine/sets';

/** Pochi team completi usati SOLO come esempi nei test di meccanica (forbici dei tooltip, pivot). Non giudicano il voto. */
export const SAMPLE_TEAMS: { name: string; team: TeamSet[] }[] = [
  { name: "Team di Simone", team: [
    {"species":"Gardevoir","item":"Gardevoirite","ability":"Trace","moves":["Hyper Voice","Psyshock","Mystical Fire","Taunt"],"nature":"Timid","evs":{"spa":252,"spd":4,"spe":252}},
    {"species":"Garchomp","item":"Dragonium Z","ability":"Rough Skin","moves":["Swords Dance","Earthquake","Outrage","Stealth Rock"],"nature":"Jolly","evs":{"atk":252,"spd":4,"spe":252}},
    {"species":"Ninetales","item":"Heat Rock","ability":"Drought","moves":["Weather Ball","Will-O-Wisp","Encore","Healing Wish"],"nature":"Timid","evs":{"spa":252,"spd":4,"spe":252}},
    {"species":"Leafeon","item":"Life Orb","ability":"Chlorophyll","moves":["Swords Dance","Knock Off","Solar Blade","Weather Ball"],"nature":"Naughty","evs":{"atk":252,"spa":4,"spe":252}},
    {"species":"Corviknight","item":"Rocky Helmet","ability":"Pressure","moves":["Brave Bird","U-turn","Body Press","Roost"],"nature":"Impish","evs":{"hp":248,"def":204,"spd":56}},
    {"species":"Greninja","item":"Life Orb","ability":"Battle Bond","moves":["Hydro Pump","Dark Pulse","Water Shuriken","Ice Beam"],"nature":"Timid","evs":{"spa":252,"spd":4,"spe":252}},
  ] },
  { name: "A2 Stall Garganacl", team: [
    {"species":"Garganacl","item":"Leftovers","ability":"Purifying Salt","moves":["Salt Cure","Recover","Protect","Stealth Rock"],"nature":"Careful","evs":{"hp":252,"def":4,"spd":252}},
    {"species":"Toxapex","item":"Black Sludge","ability":"Regenerator","moves":["Scald","Toxic","Recover","Haze"],"nature":"Bold","evs":{"hp":252,"def":252,"spd":4}},
    {"species":"Blissey","item":"Heavy-Duty Boots","ability":"Natural Cure","moves":["Seismic Toss","Soft-Boiled","Teleport","Heal Bell"],"nature":"Bold","evs":{"hp":252,"def":252,"spd":4}},
    {"species":"Corviknight","item":"Leftovers","ability":"Pressure","moves":["Brave Bird","Defog","Roost","U-turn"],"nature":"Impish","evs":{"hp":252,"def":168,"spd":88}},
    {"species":"Gliscor","item":"Toxic Orb","ability":"Poison Heal","moves":["Earthquake","Spikes","Knock Off","Protect"],"nature":"Impish","evs":{"hp":244,"def":248,"spe":16}},
    {"species":"Clefable","item":"Leftovers","ability":"Magic Guard","moves":["Moonblast","Wish","Protect","Knock Off"],"nature":"Calm","evs":{"hp":252,"def":4,"spd":252}},
  ] },
  { name: "A5 Hyper Offense", team: [
    {"species":"Glimmora","item":"Focus Sash","ability":"Toxic Debris","moves":["Mortal Spin","Power Gem","Stealth Rock","Earth Power"],"nature":"Timid","evs":{"spa":252,"spd":4,"spe":252}},
    {"species":"Kingambit","item":"Black Glasses","ability":"Supreme Overlord","moves":["Swords Dance","Kowtow Cleave","Sucker Punch","Iron Head"],"nature":"Adamant","evs":{"hp":252,"atk":252,"spd":4}},
    {"species":"Iron Valiant","item":"Booster Energy","ability":"Quark Drive","moves":["Moonblast","Close Combat","Knock Off","Encore"],"nature":"Naive","evs":{"atk":4,"spa":252,"spe":252}},
    {"species":"Tapu Lele","item":"Choice Specs","ability":"Psychic Surge","moves":["Psychic","Moonblast","Focus Blast","Psyshock"],"nature":"Timid","evs":{"spa":252,"spd":4,"spe":252}},
    {"species":"Great Tusk","item":"Booster Energy","ability":"Protosynthesis","moves":["Bulk Up","Headlong Rush","Ice Spinner","Rapid Spin"],"nature":"Jolly","evs":{"atk":252,"spd":4,"spe":252}},
    {"species":"Lopunny","item":"Lopunnite","ability":"Limber","moves":["Fake Out","Return","High Jump Kick","Ice Punch"],"nature":"Jolly","evs":{"atk":252,"spd":4,"spe":252}},
  ] },
  { name: "A6 Rain", team: [
    {"species":"Pelipper","item":"Damp Rock","ability":"Drizzle","moves":["Hurricane","Scald","U-turn","Roost"],"nature":"Bold","evs":{"hp":248,"def":252,"spd":8}},
    {"species":"Barraskewda","item":"Choice Band","ability":"Swift Swim","moves":["Liquidation","Close Combat","Aqua Jet","Flip Turn"],"nature":"Adamant","evs":{"atk":252,"spd":4,"spe":252}},
    {"species":"Archaludon","item":"Assault Vest","ability":"Stamina","moves":["Electro Shot","Draco Meteor","Flash Cannon","Body Press"],"nature":"Modest","evs":{"hp":252,"spa":252,"spd":4}},
    {"species":"Swampert","item":"Swampertite","ability":"Torrent","moves":["Waterfall","Earthquake","Ice Punch","Superpower"],"nature":"Adamant","evs":{"atk":252,"spd":4,"spe":252}},
    {"species":"Ferrothorn","item":"Leftovers","ability":"Iron Barbs","moves":["Spikes","Leech Seed","Power Whip","Knock Off"],"nature":"Relaxed","evs":{"hp":252,"def":88,"spd":168}},
    {"species":"Zapdos","item":"Heavy-Duty Boots","ability":"Static","moves":["Hurricane","Thunderbolt","Roost","Defog"],"nature":"Bold","evs":{"hp":248,"def":244,"spe":16}},
  ] },
  { name: "A7 Sand", team: [
    {"species":"Tyranitar","item":"Smooth Rock","ability":"Sand Stream","moves":["Stealth Rock","Stone Edge","Knock Off","Earthquake"],"nature":"Careful","evs":{"hp":252,"atk":4,"spd":252}},
    {"species":"Excadrill","item":"Leftovers","ability":"Sand Rush","moves":["Earthquake","Iron Head","Rapid Spin","Swords Dance"],"nature":"Adamant","evs":{"atk":252,"spd":4,"spe":252}},
    {"species":"Garchomp","item":"Garchompite","ability":"Rough Skin","moves":["Earthquake","Stone Edge","Fire Blast","Swords Dance"],"nature":"Jolly","evs":{"atk":252,"spd":4,"spe":252}},
    {"species":"Rotom-Wash","item":"Leftovers","ability":"Levitate","moves":["Volt Switch","Hydro Pump","Will-O-Wisp","Pain Split"],"nature":"Bold","evs":{"hp":252,"def":212,"spe":44}},
    {"species":"Clefable","item":"Leftovers","ability":"Magic Guard","moves":["Moonblast","Soft-Boiled","Calm Mind","Flamethrower"],"nature":"Bold","evs":{"hp":252,"def":252,"spd":4}},
    {"species":"Tapu Lele","item":"Choice Specs","ability":"Psychic Surge","moves":["Psychic","Moonblast","Focus Blast","Psyshock"],"nature":"Timid","evs":{"spa":252,"spd":4,"spe":252}},
  ] },
  { name: "A8 Sun", team: [
    {"species":"Charizard","item":"Charizardite Y","ability":"Blaze","moves":["Fire Blast","Solar Beam","Focus Blast","Roost"],"nature":"Timid","evs":{"spa":252,"spd":4,"spe":252}},
    {"species":"Venusaur","item":"Life Orb","ability":"Chlorophyll","moves":["Growth","Giga Drain","Sludge Bomb","Weather Ball"],"nature":"Modest","evs":{"spa":252,"spd":4,"spe":252}},
    {"species":"Great Tusk","item":"Booster Energy","ability":"Protosynthesis","moves":["Headlong Rush","Close Combat","Ice Spinner","Rapid Spin"],"nature":"Jolly","evs":{"atk":252,"spd":4,"spe":252}},
    {"species":"Raging Bolt","item":"Choice Specs","ability":"Protosynthesis","moves":["Thunderbolt","Draco Meteor","Thunderclap","Volt Switch"],"nature":"Modest","evs":{"hp":252,"spa":252,"spd":4}},
    {"species":"Landorus-Therian","item":"Rocky Helmet","ability":"Intimidate","moves":["Earthquake","Stealth Rock","U-turn","Taunt"],"nature":"Impish","evs":{"hp":252,"def":240,"spe":16}},
    {"species":"Toxapex","item":"Black Sludge","ability":"Regenerator","moves":["Scald","Toxic","Recover","Haze"],"nature":"Bold","evs":{"hp":252,"def":252,"spd":4}},
  ] },
  { name: "A10 Webs HO", team: [
    {"species":"Ribombee","item":"Focus Sash","ability":"Shield Dust","moves":["Sticky Web","Moonblast","Stun Spore","U-turn"],"nature":"Timid","evs":{"spa":252,"spd":4,"spe":252}},
    {"species":"Glimmora","item":"Focus Sash","ability":"Toxic Debris","moves":["Stealth Rock","Mortal Spin","Power Gem","Earth Power"],"nature":"Timid","evs":{"spa":252,"spd":4,"spe":252}},
    {"species":"Iron Moth","item":"Booster Energy","ability":"Quark Drive","moves":["Fiery Dance","Sludge Wave","Dazzling Gleam","Energy Ball"],"nature":"Timid","evs":{"spa":252,"spd":4,"spe":252}},
    {"species":"Kingambit","item":"Black Glasses","ability":"Supreme Overlord","moves":["Swords Dance","Kowtow Cleave","Sucker Punch","Iron Head"],"nature":"Adamant","evs":{"hp":252,"atk":252,"spd":4}},
    {"species":"Latios","item":"Latiosite","ability":"Levitate","moves":["Draco Meteor","Psyshock","Aura Sphere","Recover"],"nature":"Timid","evs":{"spa":252,"spd":4,"spe":252}},
    {"species":"Urshifu-Rapid-Strike","item":"Choice Band","ability":"Unseen Fist","moves":["Surging Strikes","Close Combat","Aqua Jet","U-turn"],"nature":"Jolly","evs":{"atk":252,"spd":4,"spe":252}},
  ] },
  { name: "S11 torn z chomp", team: [
    {"species":"Tornadus-Therian","item":"Heavy-Duty Boots","ability":"Regenerator","moves":["Bleakwind Storm","Defog","Knock Off","U-turn"],"nature":"Timid","evs":{"hp":248,"spa":8,"spe":252},"teraType":"Steel"},
    {"species":"Ferrothorn","item":"Leftovers","ability":"Iron Barbs","moves":["Knock Off","Leech Seed","Power Whip","Spikes"],"nature":"Impish","evs":{"hp":248,"def":116,"spd":144},"teraType":"Ghost"},
    {"species":"Garchomp","item":"Rockium Z","ability":"Rough Skin","moves":["Earthquake","Stealth Rock","Stone Edge","Swords Dance"],"nature":"Jolly","evs":{"atk":252,"spd":4,"spe":252},"teraType":"Dragon"},
    {"species":"Tapu Lele","item":"Choice Specs","ability":"Psychic Surge","moves":["Hidden Power Fire","Moonblast","Psychic","Psyshock"],"nature":"Modest","evs":{"spa":252,"spd":4,"spe":252},"teraType":"Psychic"},
    {"species":"Toxapex","item":"Rocky Helmet","ability":"Regenerator","moves":["Haze","Recover","Scald","Toxic"],"nature":"Impish","evs":{"hp":248,"def":116,"spd":144},"teraType":"Dragon"},
    {"species":"Urshifu-Rapid-Strike","item":"Choice Scarf","ability":"Unseen Fist","moves":["Close Combat","Ice Spinner","Surging Strikes","U-turn"],"nature":"Jolly","evs":{"atk":252,"spd":4,"spe":252},"teraType":"Water"},
  ] },
];
