/**
 * MONTAILLOU: THE SEVEN HEARTHS — Part 3: Remaining Region & Town NPC Dialogues (7 Trees -> 16 Total)
 * and Additional Collectible In-Game Books, Logs & Folios (8 Texts -> 22 Total).
 */

export const EXTRA_DIALOGUES = [
  {
    id: 'dlg_millers_wife',
    npcId: 'npc_villager_woman',
    npcName: 'Jeanne the Miller\'s Wife',
    title: 'Act II • Blighted Harvest at L\'Hers Watermill',
    location: 'Golden Wheat Farms & Countryside Watermill',
    accent: '#eab308',
    startNode: 'n1',
    nodes: {
      n1: {
        speaker: 'Jeanne the Miller\'s Wife',
        mood: 'Exhausted — Dusting Blackened Flour Off Her Apron',
        text: '"God bless you—are you the company Gaston sent from the Golden Fleece? Look at this flour! Yesterday it was sweet golden Pyrenean wheat; this morning the millstone ground it grey as hearth-ash, and half the southwest field turned black overnight!"',
        choices: [
          { label: '"Did you see anyone near the millstream or the standing stone after dark?"', next: 'n_culprits' },
          { label: '[Arcanist] "Let me inspect the millstone grit—this isn\'t ordinary wheat rust."', tag: 'Arcanist', next: 'n_arcane' },
          { label: '"What happened to the rest of the harvest in the barn?"', next: 'n_grain' },
        ],
      },
      n_culprits: {
        speaker: 'Jeanne the Miller\'s Wife',
        mood: 'Shivering',
        text: '"Three hooded shadows crossed the stone footbridge just after vespers—one tall woman with a crooked briar staff and two iron-masked men carrying oilskin sacks. They dumped bitter-smelling herbs right into our wooden sluice trough, then marched south toward the old boundary stone!"',
        clueUnlocked: 'Witness Report: Mother Sybille & Coven Acolytes poisoned the Watermill sluice before heading to Hearth-Stone #3.',
        choices: [
          { label: '"We\'ll drive them off Hearth-Stone #3 and check what they left behind."', next: 'end_quest' },
          { label: '"What about the grain already milled in your barn?"', next: 'n_grain' },
        ],
      },
      n_arcane: {
        speaker: 'Jeanne the Miller\'s Wife',
        mood: 'Wide-Eyed',
        text: '*Mireille rubs a pinch of blackened meal between her fingers—it faintly sparks violet.* "Crushed nightshade, limestone crypt-ash, and microscopic filings of silver! They didn\'t just poison your wheat, Jeanne—they turned your millstream into a conduit feeding vitality straight north toward the mountains!"',
        clueUnlocked: 'Arcane Analysis: The millstream blight is an active vitality siphon draining northeast toward Montaillou.',
        choices: [
          { label: '"Stay indoors with the shutters bolted. We\'re ending this at Hearth-Stone #3."', next: 'end_quest' },
        ],
      },
      n_grain: {
        speaker: 'Jeanne the Miller\'s Wife',
        mood: 'Pleading',
        text: '"Twenty sacks are stacked in the barn—half Valfoix\'s winter bread! If we burn it, my family starves; if we sell it tainted, the Consuls will brick our ovens shut. Maybe Beatrice up in Montaillou knows a salt-wash to save it—if you can cleanse the standing stone first!"',
        choices: [
          { label: '"Cleanse the stone first, then we\'ll decide how to save the grain."', next: 'end_quest' },
        ],
      },
      end_quest: {
        speaker: 'Jeanne the Miller\'s Wife',
        mood: 'Hopeful',
        text: '"My husband\'s lucky brass grindstone charm is yours if you clear that hex-witch out of our wheat. Watch out for the wild boars—the black stalks have driven them fierce!"',
        questUpdate: 'Objective Updated: Confront Mother Sybille & Coven Acolytes at Hearth-Stone #3',
        choices: [],
      },
    },
  },
  {
    id: 'dlg_river_ferryman',
    npcId: 'npc_villager_man',
    npcName: 'Old Mathieu the Ferryman',
    title: 'Act II • Mist Over the Weeping Ford',
    location: 'Weeping River Dock & Tollhouse',
    accent: '#06b6d4',
    startNode: 'n1',
    nodes: {
      n1: {
        speaker: 'Old Mathieu the Ferryman',
        mood: 'Leaning Over His Moored Rowboat',
        text: '"Don\'t ask me to pole you across tonight, travelers—the bridge still holds if your boots are brave, though I wouldn\'t linger over the water. Ever since those hooded cultists hammered silver into the riverside sanctum, L\'Hers River has been whispering names."',
        choices: [
          { label: '"Whispering names? Whose names?"', next: 'n_names' },
          { label: '[Cleric] "Restless dead cling to desecrated shrines. Who built that sanctum across the bridge?"', tag: 'Cleric', next: 'n_shrine' },
          { label: '"Sergeant Arnaud said two Valfoix watchmen vanished here. Did you see what took them?"', next: 'n_guards' },
        ],
      },
      n_names: {
        speaker: 'Old Mathieu the Ferryman',
        mood: 'Haunted',
        text: '"Not Valfoix names—Montaillou names! Clergue, Maury, Planissoles, Belot... Soft as river-foam under the bridge arches, like a priest reading roll call to drowned men. Made the hair on my neck stand straight up."',
        clueUnlocked: 'River Omen: The spectral mist at Weeping Ford whispers Montaillou household (ostal) names.',
        choices: [
          { label: '"Who built that ruined stone shrine on the west bank?"', next: 'n_shrine' },
          { label: '"Stay by your lantern, Mathieu. We\'ll banish the wraiths across the bridge."', next: 'end_ford' },
        ],
      },
      n_shrine: {
        speaker: 'Old Mathieu the Ferryman',
        mood: 'Reverent',
        text: '"Old monks from Sainte-Croix, generations before the abbey crumbled. Brother Eloi used to come down every winter solstice to bless the water and pour clean hearth-ash on the standing stone. He drowned trying to pull a silver spike out of it twenty winters ago—never found his silver locket."',
        clueUnlocked: 'Search Hint: Look for Brother Eloi\'s silver locket near Hearth-Stone #4.',
        choices: [
          { label: '"We\'ll find Eloi\'s locket and put the ford to rest."', next: 'end_ford' },
        ],
      },
      n_guards: {
        speaker: 'Old Mathieu the Ferryman',
        mood: 'Grim',
        text: '"Pale blue shapes rose right off the water—shrouds wet as pond-weed, eyes like winter starlight. The boys swung iron halberds straight through them like cutting fog! If you cross that bridge, bring blessed fire or Master Guilhem\'s silvered steel."',
        choices: [
          { label: '"Good advice. Keep your boat moored until the mist clears."', next: 'end_ford' },
        ],
      },
      end_ford: {
        speaker: 'Old Mathieu the Ferryman',
        mood: 'Nods Quietly',
        text: '"May the river run clear again by morning, friends."',
        questUpdate: 'Objective Updated: Cross Weeping Ford Bridge & Cleanse Hearth-Stone #4',
        choices: [],
      },
    },
  },
  {
    id: 'dlg_alpine_shepherd',
    npcId: 'npc_villager_man',
    npcName: 'Raimond of the High Pass',
    title: 'Act I/II • Trapped Below the Wolf Crag',
    location: 'High Shepherd Passes (Abandoned Hut)',
    accent: '#a855f7',
    startNode: 'n1',
    nodes: {
      n1: {
        speaker: 'Raimond the Shepherd',
        mood: 'Huddled Beside His Campfire',
        text: '"Keep your voices low! Thank Heaven Pierre sent someone with blades! My three surviving ewes are penned behind the hut, and a pack of amber-eyed dire wolves—and something MUCH bigger with briars tangled in its fur—have claimed the old standing stone up the ridge!"',
        choices: [
          { label: '"Something bigger than a dire wolf?"', next: 'n_bear' },
          { label: '[Ranger] "A cave bear driven down from the snowline... and briars don\'t grow on healthy fur."', tag: 'Ranger', next: 'n_bear' },
          { label: '"Did you see anyone else climb through the natural rock arch?"', next: 'n_key' },
        ],
      },
      n_bear: {
        speaker: 'Raimond the Shepherd',
        mood: 'Trembling',
        text: '"An enormous Pyrenean cave bear! Glowing violet cracks split its shoulders like lightning in dark bark. Every time that standing stone hums, the beast roars and shakes the scree loose. Don\'t rush it head-on—use the boulders for cover!"',
        choices: [
          { label: '"Did anyone human visit the stone before the beasts arrived?"', next: 'n_key' },
          { label: '"Keep the fire bright for your ewes. We\'ll clear the pass."', next: 'end_pass' },
        ],
      },
      n_key: {
        speaker: 'Raimond the Shepherd',
        mood: 'Puzzled',
        text: '"Two nights ago, a cloaked traveler came through the limestone arch from the direction of Montaillou—limping slightly on his left boot, carrying a brass lantern. He knelt by the stone for an hour. When he hurried back east, something small and silver fell off his belt into the cairn stones!"',
        clueUnlocked: 'Eyewitness: A cloaked figure from Montaillou dropped a silver key beside Hearth-Stone #1!',
        choices: [
          { label: '"We\'ll search that cairn the moment the wolves are down."', next: 'end_pass' },
        ],
      },
      end_pass: {
        speaker: 'Raimond the Shepherd',
        mood: 'Relieved',
        text: '"If you survive that bear, check the iron-bound stash chest behind the upper sheepfold—my uncle hid a pouch of silver and alpine herbs there before the troubles started!"',
        choices: [],
      },
    },
  },
  {
    id: 'dlg_apothecary',
    npcId: 'npc_apothecary',
    npcName: 'Master Anselme the Apothecary',
    title: 'Act I/II • Elixirs, Blight & Alchemy of Valfoix',
    location: 'Valfoix SW Quarter (Apothecary Shop)',
    accent: '#10b981',
    startNode: 'n1',
    nodes: {
      n1: {
        speaker: 'Master Anselme',
        mood: 'Adjusting Brass Spectacles — Holding Glowing Emerald Flask',
        text: '"Ah! Adventurers with mud on their greaves and—hmm, sniff, sniff—faint ozone of Pyrenean limestone blight on their cloaks! Step carefully past the mortar; I have emerald healing draughts, antivenom salves, and purified salt-tinctures."',
        choices: [
          { label: '"Can you tell us what\'s actually poisoning the crops and river?"', next: 'n_science' },
          { label: '[Side Quest: Offer Extra Frost-Lavender from Beatrice]', tag: 'Herb Trade', next: 'n_herbs' },
          { label: '"Show us your potions and remedies."', next: 'end_shop' },
        ],
      },
      n_science: {
        speaker: 'Master Anselme',
        mood: 'Fascinated Yet Concerned',
        text: '"I tested blackened wheat roots and a jar of Weeping Ford water over my alembic. No natural plague produces this! The organic moisture is being literally *pulled* uphill along an unseen mineral current—bound by traces of ultra-pure Roman silver and wild mountain nightshade. Someone is using old alchemical resonance on a provincial scale!"',
        clueUnlocked: 'Alchemical Proof: The valley blight is an engineered mineral siphon powered by Roman silver.',
        choices: [
          { label: '"Could salt-tincture purify the Miller\'s stored grain?"', next: 'n_herbs' },
          { label: '"We\'ll remember that. Let\'s stock up on healing draughts."', next: 'end_shop' },
        ],
      },
      n_herbs: {
        speaker: 'Master Anselme',
        mood: 'Delighted',
        text: '"Genuine unblighted alpine frost-lavender from Beatrice de Planissoles?! Splendid woman—knows twice as much botany as half the physicians in Toulouse! Here: half-price draughts for your entire company, plus a jar of my Silver-Salt Purifier for the Miller\'s barn!"',
        questUpdate: 'Unlocked: Permanent 50% Apothecary Discount + Silver-Salt Grain Purifier',
        choices: [],
      },
      end_shop: {
        speaker: 'Master Anselme',
        mood: 'Cheerful',
        text: '"Drink before the wound festers, never after! Safe travels across the passes."',
        choices: [],
      },
    },
  },
  {
    id: 'dlg_bard_troubadour',
    npcId: 'npc_bard_troubadour',
    npcName: 'Jaufre the Occitan Troubadour',
    title: 'Act I–III • Ballads of the Seven Warm Stones',
    location: 'Valfoix Market Square (Outside Golden Fleece)',
    accent: '#f97316',
    startNode: 'n1',
    nodes: {
      n1: {
        speaker: 'Jaufre the Troubadour',
        mood: 'Strumming a Bright D-Dorian Chord on His Pear-Shaped Lute',
        text: '"Ho, heroes of high Montaillou! Toss a silver coin or lend an ear—shall I play *Market Day in Valfoix*, a stomping hurdy-gurdy jig from the Golden Fleece, or the oldest song in the Pyrenees?"',
        choices: [
          { label: '"Sing us the oldest song in the Pyrenees—what do the troubadours know about Montaillou?"', next: 'n_song' },
          { label: '"What gossip are travelers singing across the taverns lately?"', next: 'n_gossip' },
          { label: '"Keep playing! This square needs good music."', next: 'end_play' },
        ],
      },
      n_song: {
        speaker: 'Jaufre the Troubadour',
        mood: 'Drops Into a Soft, Haunting Minor Arpeggio',
        text: '"Before Count Roger ever laid stone on Montaillou\'s crag, the hill-singers called it *Mons Alionis*—the Hill of the Sleeping Stag. They sang that seven warm hearth-stones pinned the beast\'s antlers beneath the chalk, and that as long as the village hearths kept burning in kindness, winter could never wear a crown."',
        clueUnlocked: 'Troubadour Lore: Montaillou ("Hill of the Sleeping Stag") was built directly atop the Hollow Shepherd\'s prison.',
        choices: [
          { label: '"Any verses about how to put the Stag back to sleep?"', next: 'n_verse' },
          { label: '"A chilling tale, Jaufre. Thank you."', next: 'end_play' },
        ],
      },
      n_verse: {
        speaker: 'Jaufre the Troubadour',
        mood: 'Winks With a Flourish',
        text: '"Aye—the lost refrain! *\'Break the silver, speak the name / Feed the seventh stone clean flame / Neither priest nor king may bind / What warm hearts leave far behind.\'* Make of that what you will, champions—it rhymes better over spiced wine!"',
        choices: [
          { label: '"We\'ll remember every word when we face the Seventh Hearth."', next: 'end_play' },
        ],
      },
      n_gossip: {
        speaker: 'Jaufre the Troubadour',
        mood: 'Leaning In Conspiratorially',
        text: '"Word from the eastern ridge says a masked choirmaster—Master Corvin, once kicked out of Carcassonne Cathedral for singing backward litanies—was spotted climbing toward Watchtower Ridge with an iron brazier big enough to roast an ox!"',
        clueUnlocked: 'Rumor: Disgraced choirmaster Master Corvin commands the Watchtower Ridge signal beacon.',
        choices: [
          { label: '"That explains the violet fire on the northeastern cliff. Thanks, Jaufre."', next: 'end_play' },
        ],
      },
      end_play: {
        speaker: 'Jaufre the Troubadour',
        mood: 'Bows Low With Feathered Beret',
        text: '"Win me a grand ending up in those mountains, and I\'ll write a ballad about your company that outlives the Count of Foix himself!"',
        choices: [],
      },
    },
  },
  {
    id: 'dlg_caravan_peddler',
    npcId: 'npc_merchant_peddler',
    npcName: 'Bertran the Caravan Peddler',
    title: 'Act I/II • Trade & Ambush Warnings on the Switchback',
    location: 'Switchback Shepherd Hamlet & Valfoix Square',
    accent: '#b45309',
    startNode: 'n1',
    nodes: {
      n1: {
        speaker: 'Bertran the Peddler',
        mood: 'Hefting His Loaded Carpet Backpack & Brass Scales',
        text: '"Whoa there! Friends with real steel—not another highwayman with a crossbow! Care to trade for Aragon spices, oiled bowstrings, or traveler\'s rations? I barely slipped past the Whispering Pine Crossroads before Captain Reynaud flipped Gaston\'s wine wagon!"',
        choices: [
          { label: '"Crossbows at the Crossroads? How many bandits are dug in down there?"', next: 'n_ambush' },
          { label: '[Rogue] "Funny—you\'re running the same salt-route I used to smuggle. Who\'s paying Reynaud?"', tag: 'Rogue', next: 'n_rogue' },
          { label: '"Show us what travel gear you\'re carrying."', next: 'end_trade' },
        ],
      },
      n_ambush: {
        speaker: 'Bertran the Peddler',
        mood: 'Pointing Down the Gorge',
        text: '"Two crossbowmen perched up by the ruined roadside shrine—watch your heads, they\'ve got clear high-ground sightlines over the road! Use the overturned wine wagon for half-cover and flank left through the autumn birches!"',
        clueUnlocked: 'Tactical Tip: Flank Whispering Pine Crossroads through the birches and use the overturned wagon for cover.',
        choices: [
          { label: '"Smart scouting, Bertran. Stay safe at the hamlet until we clear the road."', next: 'end_trade' },
        ],
      },
      n_rogue: {
        speaker: 'Bertran the Peddler',
        mood: 'Grins Knowingingly',
        text: '"Ha! Corinne Ash-Step, still keeping your boots quiet! Listen—Reynaud\'s boys aren\'t working for any Foix baron. They paid for my confiscated salt in dull antique Roman silver coins stamped with a little black hearth-flame. And their courier always rides *north* toward Montaillou before dawn."',
        clueUnlocked: 'Smuggler Intel: Brigand couriers ride north toward Montaillou before dawn.',
        choices: [
          { label: '"North to Montaillou... We\'ll get to the bottom of it."', next: 'end_trade' },
        ],
      },
      end_trade: {
        speaker: 'Bertran the Peddler',
        mood: 'Clinks Brass Balance Scale',
        text: '"Fair weight and honest coin! Find me in Valfoix Market Square once the roads are safe!"',
        choices: [],
      },
    },
  },
  {
    id: 'dlg_corvin_watchtower',
    npcId: 'enemy_coven_warlock',
    npcName: 'Master Corvin of the Black Hearth',
    title: 'Act II Finale • Showdown at the Burning Beacon',
    location: 'Watchtower Ridge (Hearth-Stone #7)',
    accent: '#ec4899',
    startNode: 'n1',
    nodes: {
      n1: {
        speaker: 'Master Corvin',
        mood: 'Silver Mask Gleaming Beneath Antler Crown — Violet Flames Roaring',
        text: '*Seven shimmering lines of violet-amber fire arc visibly across the Pyrenean sky from the tower parapet—all converging dead-center on Château de Montaillou far to the west.* "Look west, little mercenaries! Behold the greatest choral chord ever struck in limestone! Your beloved priest lit the first spark—and tonight the Seventh Beacon completes the harmony!"',
        choices: [
          { label: '"Father Bernard thinks you\'re building a protective shield for Montaillou! You lied to him!"', next: 'n_betrayal' },
          { label: '[Arcanist] "Your harmonic inversion is unstable—extinguish this beacon and the whole ley-ring collapses!"', tag: 'Arcanist', next: 'n_fight' },
          { label: '"Enough speeches, choirmaster. Put out that fire or burn with it!"', next: 'n_fight' },
        ],
      },
      n_betrayal: {
        speaker: 'Master Corvin',
        mood: 'Cold Echoing Laugh Behind the Silver Mask',
        text: '"Oh, dear tender-hearted Father Bernard! So afraid of tax-collectors and winter frost that he handed us the Montaillou Parish Seal on a velvet pillow! Did he truly think an ancient hunger older than Rome would content itself with warming thirty-nine stone chimneys? The Shepherd comes to claim the ENTIRE province!"',
        clueUnlocked: 'FINAL CONFIRMATION: Master Corvin manipulated Father Bernard; all 7 ley-lines converge on Château de Montaillou!',
        choices: [
          { label: '"Then we snuff out your Seventh Beacon right here—and ride straight home to Montaillou!"', next: 'n_fight' },
        ],
      },
      n_fight: {
        speaker: 'Master Corvin',
        mood: 'Raises Forked Obsidian Hearth Staff',
        text: '"Acolytes! Crossbowmen! Hold the parapet! Let their ashes feed the Seventh Hearth!"',
        questUpdate: 'BOSS COMBAT: Master Corvin & Watchtower Coven • Unlocks Act III Return to Montaillou!',
        choices: [],
      },
    },
  },
];

export const EXTRA_BOOKS_AND_NOTES = [
  {
    id: 'book_15_shepherd_rubbing',
    title: 'Charcoal Rubbing of Hearth-Stone #1',
    format: 'Folded Charcoal Stone Rubbing',
    region: 'High Shepherd Passes (Hearth-Stone #1)',
    accent: '#a855f7',
    clueTag: 'Runic Study • Act I',
    body: `[Sketched quickly in campfire charcoal by Mireille after clearing the wolf pack:]\n\nBeneath the fresh chisel-marks where pure silver wire was hammered into the menhir, an older carving survives in worn pre-Roman spirals: a stag's antlers crossed by seven small hearth-flames pointing INWARD.\n\nThe newly hammered silver wire flips every flame outward—turning a containment seal into a siphon. Whoever carved these grooves used a mason's chisel AND a jeweler's punch identical to ecclesiastical seal-work.`,
  },
  {
    id: 'book_16_millers_harvest_log',
    title: 'Miller\'s Autumn Grain & Sluice Tally',
    format: 'Flour-Dusted Timber Tally Book',
    region: 'Golden Wheat Farms & Mill (Watermill Porch)',
    accent: '#eab308',
    clueTag: 'Timeline Clue • Act II',
    body: `12th October — Waterwheel axle greased; 42 sacks fine golden wheat ground for Valfoix bakers.\n15th October — Strange frost on the south meadow at noon; millpond smelled faintly of crushed nightshade.\n17th October — Spotted a lone priest-like figure watching the footbridge from the oak ridge, though he turned back when our hound barked. Two hours later, three masked strangers dumped ash into the sluice gate.\n18th October — Half the lower terrace wheat blackened to the roots. God preserve our winter bread.`,
  },
  {
    id: 'book_17_ferryman_tollbook',
    title: 'Old Mathieu\'s River Crossing Toll-Book',
    format: 'Damp Leather Pocket Ledger',
    region: 'Weeping River Shrine (Ferryman\'s Tollhouse)',
    accent: '#06b6d4',
    clueTag: 'Worldbuilding & Clue • Act II',
    body: `Crossing Tolls — Weeping Ford Arched Bridge (October 1321):\n\n• 9 Oct: 4 wool carts from Montaillou (Paid in Foix pennies — honest weight).\n• 11 Oct: 2 Valfoix Watchmen patrolling west bank — NEVER RETURNED across bridge.\n• 14 Oct: Closed iron-wheeled handcart after sunset, escorted by two silent hooded men. Paid 3 antique Roman silver coins—cold to the touch, stamped with a burning hearth. Refused to open canvas tarp; smelled strongly of wet limestone and incense.`,
  },
  {
    id: 'book_18_apothecary_compendium',
    title: 'Master Anselme\'s Compendium of Pyrenean Herbs',
    format: 'Stitched Emerald-Bound Herbal',
    region: 'Valfoix Apothecary Shop (Counter)',
    accent: '#10b981',
    clueTag: 'Alchemy & Crafting Lore',
    body: `On Useful Plants of the High Ariège:\n\n1. Alpine Frost-Lavender: Grows only beside limestone crags above the timberline. Boiled with clean spring water, it mends sword-cuts and clears winter fever.\n2. Pyrenean Bitter Nightshade: Strictly poisonous; used by dishonest poachers to stun boars—or by occultists to sour living soil.\n3. White Hearth-Ash & Rock Salt: Simple kitchen staples, yet our ancestors swore a pinch cast upon a corrupted boundary stone breaks minor hexes and clears ghostly river-fog.`,
  },
  {
    id: 'book_19_troubadour_songbook',
    title: 'Chansonnier of the County of Foix',
    format: 'Illuminated Parchment Songbook',
    region: 'Valfoix Market Square (Beside Jaufre\'s Bench)',
    accent: '#f97316',
    clueTag: 'Music & Culture Lore',
    body: `Repertoire of Jaufre de Mirepoix, Troubadour:\n\n• "Woodsmoke Over Montaillou" (D Dorian waltz — beloved by mountain shepherds)\n• "Market Day in Valfoix" (G Mixolydian estampie — guaranteed to earn copper coins by the fountain well)\n• "Casks of the Golden Fleece" (Fast D Dorian hurdy-gurdy stomp — Gaston pays two free pints per chorus!)\n• "Lament of Sainte-Croix" (Forbidden to sing inside the Courthouse; makes Brother Matthieu frown fiercely)\n• "The Seven Warm Stones" (Oldest lullaby in the valley — keep the final stanza hushed near Montaillou's château!).`,
  },
  {
    id: 'book_20_arnaud_watch_log',
    title: 'Sergeant Arnaud\'s North Gatehouse Night Log',
    format: 'Iron-Clipped Guard Roster',
    region: 'Valfoix North Gatehouse (Guard Table)',
    accent: '#38bdf8',
    clueTag: 'Key Evidence • Silver Smuggling',
    body: `NIGHT WATCH REPORT — VALFOIX NORTH BRIDGE:\n\n16 October, Third Bell After Midnight:\nSingle two-horse covered wagon crossed north toward the Pine Road flying a green-and-ochre Montaillou Parish sash. Driver presented a valid red-wax safe-conduct signed personally by Father Bernard Clergue.\n\nCargo declared: "Salvaged roofing lead for Montaillou Chapel." Note: Wagon wheels sank two inches deeper into the cobbles than timber or lead warrants, and one crate corner leaked pale grey silver-mine dust. Forwarding copy to Brother Matthieu's clerk.`,
  },
  {
    id: 'book_21_corvin_ritual_notes',
    title: 'Master Corvin\'s Watchtower Acoustic Notes',
    format: 'Silver-Inked Ritual Folio',
    region: 'Watchtower Ridge (Sentry Camp Tent)',
    accent: '#ec4899',
    clueTag: 'Villain Lore • The Seven-Note Chord',
    body: `To wake what sleeps beneath chalk requires neither blood sacrifice nor demon-gates—merely pitch, metal, and memory.\n\nEach of the seven Pyrenean menhirs rings at a distinct modal interval when inlaid with conductive Roman silver. Strike all seven together—one stone per note of the dark Phrygian mode—and the hollow amphitheater beneath Château de Montaillou becomes a vast cathedral resonance chamber.\n\nLet Father Bernard speak the thirty-nine living household names into that chord, and the Hollow Shepherd will stride forth in living ember!`,
  },
  {
    id: 'book_22_epilogue_decree',
    title: 'Charter of the Restored Valley (Chronicle Epilogue)',
    format: 'Gilded Count of Foix Charter',
    region: 'Unlocked Upon Completing Act III Finale',
    accent: '#f59e0b',
    clueTag: 'Campaign Epilogue Chronicle',
    body: `Recorded in the Annals of Valfoix & Montaillou, Winter 1321:\n\nLet it be remembered that when seven ancient Hearth-Stones burned violet across the Pyrenees and winter's antlered shadow stirred beneath Château de Montaillou, a company of three heroes from the mountain village walked every valley road, unmasked the Black Hearth Coven, and stood unyielding in the Sunken Crypt.\n\nWhether remembered for the Warm Hearth restored, the Silver Peace sworn with Brother Matthieu, or the dread Black Ember claimed in secret—so long as smoke rises over Montaillou's stone roofs, the troubadours of Valfoix will sing their names.`,
  },
];
