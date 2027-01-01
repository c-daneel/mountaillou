/**
 * Appends/updates the 8 approved interactive POI Dialogue Vignette trees (`dlg_poi_*`)
 * inside `story/story_data.json` while strictly preserving `books.length === 26` and `quests.length === 14`.
 */
import fs from 'node:fs';
import path from 'node:path';

const STORY_PATH = path.resolve('D:/Montaillou/story/story_data.json');
const PUB_STORY_PATH = path.resolve('D:/Montaillou/public/data/story_data.json');

const POI_DIALOGUES = [
  {
    id: 'dlg_poi_02_beech', npcId: 'poi_hollow_beech_cache', npcName: 'Hollow Giant Beech',
    title: 'Arbre dels Parfaits — Dead-Drop', location: 'Pyrenean Woods', accent: '#c98b2c', startNode: 'n0',
    nodes: {
      n0: {
        speaker: 'Hollow Giant Beech', mood: 'Hushed',
        text: 'A split ancient beech leans over a mossy boulder scratched with a faint chalk dove. Inside the dark cleft sits a loose slate shelf—an Occitan dead-drop left for trusted friends of the ostals.',
        choices: [
          { label: 'Give the Trusted-Kin tally sign & lift the oilskin satchel', tag: 'Trusted Kin', next: 'n_cache', clue: 'Hollow Beech Dead-Drop: Wrapped note names a midnight solier reading inside Montaillou Fort & Lizier ostals for Hearth-Sworn kin.' },
          { label: '[Ranger] Trace the chalk dove & fresh boot-marks around the roots', tag: 'Ranger', next: 'n_ranger', clue: 'Ranger Bark-Sign: Bon Homme scouts slipped north toward Montségur carrying beeswax tapers and rock-salt.' },
          { label: 'Leave the hollow undisturbed', next: null },
        ],
      },
      n_cache: {
        speaker: 'Hollow Giant Beech', mood: 'Secret',
        text: 'Beneath the slate lies a waxed oilskin satchel holding Pyrenean beeswax, mountain rue, silver deniers, and a ciphered note praising those who keep faith with the village hearths.',
        choices: [{ label: 'Pocket the dead-drop & replace the slate cleanly', next: null }],
      },
      n_ranger: {
        speaker: 'Hollow Giant Beech', mood: 'Keen Eye',
        text: 'Your forest eye spots the hidden notch beneath the root-flare without needing an ostal password. You recover a tucked Beeswax Votive and Fadas’ Spring-Moss left for passing guides.',
        choices: [{ label: 'Tuck the supplies into your pack & brush away your tracks', next: null }],
      },
    },
  },
  {
    id: 'dlg_poi_04_deadfall', npcId: 'poi_poacher_deadfall', npcName: 'Poacher’s Deadfall',
    title: 'Trapa del Caçaire — Bear-Claw Hollow', location: 'Mountain Timberline', accent: '#b45309', startNode: 'n0',
    nodes: {
      n0: {
        speaker: 'Poacher’s Deadfall', mood: 'Tense',
        text: 'A heavy weighted timber deadfall hangs over a rock-salt lure beside claw-scarred limestone. Near the bushes, a shepherd’s patou hound whimpers with its paw caught in a hemp snare-loop—while deep growls echo from the rocky overhang behind.',
        choices: [
          { label: 'Disarm the deadfall trigger & salvage Poacher’s Snares', tag: 'Salvage', next: 'n_disarm' },
          { label: 'Cut loose the trapped shepherd hound (Maury Trust +15)', tag: 'Mercy', next: 'n_hound', clue: 'Freed Patou Hound: The collar bell bears Ostal Maury’s stamp—Pierre’s shepherds will remember this kindness.' },
          { label: 'Bait the salt-log & draw out the Alpha Crag-Bear!', tag: 'Ambush', next: 'n_bear' },
          { label: 'Back away quietly from the hollow', next: null },
        ],
      },
      n_disarm: {
        speaker: 'Poacher’s Deadfall', mood: 'Crafty',
        text: 'You wedge the trip-pin, lower the weighted oak log safely, and coil two barbed iron-weighted snares—ready to root charging foes in combat.',
        choices: [{ label: 'Stow the 2× Poacher’s Weighted Snares', next: null }],
      },
      n_hound: {
        speaker: 'Poacher’s Deadfall', mood: 'Grateful',
        text: 'The big white Pyrenean hound licks your gauntlet, shakes out its paw, and bounds back down the pasture trail toward Montaillou and Prades.',
        choices: [{ label: 'Watch the hound bound safely home', next: null }],
      },
      n_bear: {
        speaker: 'Alpha Crag-Bear', mood: 'Ferocious',
        text: 'A massive scar-flanked crag-bear bursts from the karst hollow, jaws snapping for the salt-log! Defeating the beast will yield prized Bearhide armor.',
        choices: [{ label: 'Draw steel — fight the Alpha Crag-Bear!', tag: 'Combat', next: null }],
      },
    },
  },
  {
    id: 'dlg_poi_05_cordon', npcId: 'poi_inquisition_cordon', npcName: 'Inquisition Cordon Sergeant',
    title: 'Barratge del Tribunal — Road-Cordon', location: 'Pyrenean Highway', accent: '#dc2626', startNode: 'n0',
    nodes: {
      n0: {
        speaker: 'Inquisition Cordon Sergeant', mood: 'Stern',
        text: 'The red counterweighted toll bar creaks beneath Bishop Jacques Fournier’s crimson pennant. A halberdier steps forward from the stone booth, squinting at your travel-stained cloaks beside the nailed yellow-cross placards.',
        choices: [
          { label: 'Present Safe-Conduct / Ostal Clergue Writ / Yellow-Cross Disguise', tag: 'Safe Passage', next: 'n_pass' },
          { label: 'Pay the 18g highway road-toll & move on quietly', tag: '18g Toll', next: 'n_toll' },
          { label: '[Rogue / Night Curfew] Slip behind the booth & blot your names from the ledger (-12% Suspicion)', tag: 'Sabotage', next: 'n_sabotage', clue: 'Cordon Ledger Blotted: Fournier’s road-clerk listed three smuggler ravine hatches outside town walls.' },
          { label: 'Force the cordon — defeat the garrison & seize the Confiscation Chest! (+25% Suspicion)', tag: 'Combat', next: 'n_fight' },
          { label: 'Step back from the toll bar', next: null },
        ],
      },
      n_pass: {
        speaker: 'Inquisition Cordon Sergeant', mood: 'Measured',
        text: 'The sergeant inspects your wax seal and nods curtly. "Pass through, traveler—and mind the curfew bells when dusk falls."',
        choices: [{ label: 'Proceed down the highway', next: null }],
      },
      n_toll: {
        speaker: 'Inquisition Cordon Sergeant', mood: 'Mercenary',
        text: 'Silver deniers clink into the iron toll-box. The clerk scratches a quick mark in his roll and waves your company past.',
        choices: [{ label: 'Continue on your way', next: null }],
      },
      n_sabotage: {
        speaker: 'Inquisition Cordon Sergeant', mood: 'Unaware',
        text: 'While the brazier smoke drifts across the road, you smear wet ash across the parchment summons list—cooling Tribunal suspicion before slipping back into the shadows.',
        choices: [{ label: 'Slip away unseen', next: null }],
      },
      n_fight: {
        speaker: 'Inquisition Cordon Sergeant', mood: 'Hostile',
        text: '"Treason against the Holy Office of Pamiers! Sound the horn—seize them!" Defeating the garrison will permanently open this barrier and unlock the Iron Confiscation Chest.',
        choices: [{ label: 'Engage the Cordon Garrison!', tag: 'Combat', next: null }],
      },
    },
  },
  {
    id: 'dlg_poi_07_cart', npcId: 'poi_smuggler_cart', npcName: 'Overturned Salt Cart',
    title: 'Carreta Trencada — Sabotaged Wreck', location: 'Mountain Pass Road', accent: '#d97706', startNode: 'n0',
    nodes: {
      n0: {
        speaker: 'Overturned Salt Cart', mood: 'Suspicious',
        text: 'A mule cart lies tipped against a mossy boulder, its axle neatly sawed halfway through. Spilled Aragon rock-salt dusts the spilled claret puddle—and glinting beneath the cracked wheel hub lies a heavy silver seal-ring stamped with a shepherd-crook and bell.',
        choices: [
          { label: 'Inspect the sawed axle & recover the Silver Seal-Ring', tag: 'Investigate', next: 'n_ring', clue: 'Sabotaged Salt Cart: Someone sawed the axle before the switchback. The dropped Silver Seal-Ring bears a shepherd-crook and bell—Pierre Maury or the Prades Tavernier would know its owner.' },
          { label: 'Salvage unbroken Aragon Rock-Salt blocks (+2 Material)', tag: 'Salvage', next: 'n_salt' },
          { label: 'Leave the wreck behind', next: null },
        ],
      },
      n_ring: {
        speaker: 'Overturned Salt Cart', mood: 'Clue Found',
        text: 'You wipe claret from the Salt-Factor’s Silver Seal-Ring and slip it into your ledger pouch. No brigand leaves salt behind by accident—someone wanted this shipment delayed before Pamiers clerks arrived.',
        choices: [{ label: 'Keep the Silver Seal-Ring to show Pierre Maury or the Prades Tavernier', next: null }],
      },
      n_salt: {
        speaker: 'Overturned Salt Cart', mood: 'Practical',
        text: 'You pry two dry crystalline blocks of Aragon rock-salt free from the canvas sacks.',
        choices: [{ label: 'Pack the 2× Aragon Rock-Salt Blocks', next: null }],
      },
    },
  },
  {
    id: 'dlg_poi_11_confiscated', npcId: 'poi_confiscated_ostal', npcName: 'Confiscated Heretic Ostal',
    title: 'Ostal Confiscat — Bishop’s Seal', location: 'Parish Lane', accent: '#e6b822', startNode: 'n0',
    nodes: {
      n0: {
        speaker: 'Confiscated Heretic Ostal', mood: 'Grim',
        text: 'Heavy cross-boards bar the oak door beneath a crimson-sealed Latin confiscation writ signed by Bishop Jacques Fournier. Beside the threshold, a cellar shutter sits barely ajar.',
        choices: [
          { label: 'Read the Latin confiscation writ in daylight', tag: 'Daylight', next: 'n_writ', clue: 'Confiscation Writ: The household’s silver keepsakes and weaving looms were impounded pending Pamiers testimony—only accessible under cover of Night Curfew.' },
          { label: '[Night Curfew] Pry the ajar cellar shutter & rescue family heirlooms', tag: 'Night Curfew', next: 'n_heist' },
          { label: 'Step back before the watch takes notice', next: null },
        ],
      },
      n_writ: {
        speaker: 'Confiscated Heretic Ostal', mood: 'Solemn',
        text: 'The parchment lists seized sheep, hearth-kettles, and linen coffers. Returning under Night Curfew (20:30–05:30) would let you rescue the family’s hidden keepsakes—provided no town guard spots you.',
        choices: [{ label: 'Note the family name and move on', next: null }],
      },
      n_heist: {
        speaker: 'Confiscated Heretic Ostal', mood: 'Stealth',
        text: 'Under cover of curfew darkness, you slip the cellar latch and retrieve the family’s hidden heirloom chest—earning deep gratitude across the ostal.',
        choices: [{ label: 'Slip back into the lane with the rescued keepsakes', next: null }],
      },
    },
  },
  {
    id: 'dlg_poi_14_solier', npcId: 'poi_solier_hideout', npcName: 'False-Wall Solier Hayloft',
    title: 'Amagatall del Solier — Parfait Hideout', location: 'Ostal Upper Loft', accent: '#a855f7', startNode: 'n0',
    nodes: {
      n0: {
        speaker: 'False-Wall Solier Hayloft', mood: 'Secretive',
        text: 'Behind stacked hay bales, a recessed oak plank wall hides a narrow iron latch. Faint candlelight and the murmur of Occitan scripture seep through the timber seam.',
        choices: [
          { label: '[Hearth-Sworn Trust >= 75] Give the midnight knock & enter the Parfait reading loft', tag: 'Hearth-Sworn', next: 'n_open', clue: 'Solier Consolamentum Proof: Hidden witnesses confirmed Montaillou’s families never served the Coven’s Black Hearth.' },
          { label: '[Rogue] Pick the hidden plank latch uninvited (-10 Ostal Trust)', tag: 'Rogue', next: 'n_rogue', clue: 'Solier Sanctuary Uncovered: You found the concealed Gospel lectern and Consolamentum keepsake behind the hayloft wall.' },
          { label: 'Leave the false wall sealed', next: null },
        ],
      },
      n_open: {
        speaker: 'Hidden Bon Homme', mood: 'Reverent',
        text: '"Peace to your house, Hearth-Sworn friend." The elder places the Consolamentum Silver Band into your palm and shares peaceful testimony clearing the village’s good name.',
        choices: [{ label: 'Accept the Consolamentum Silver Band & close the loft quietly', next: null }],
      },
      n_rogue: {
        speaker: 'False-Wall Solier Hayloft', mood: 'Startled',
        text: 'The latch yields to your pick with a soft click. The loft stands hastily vacated—leaving the Consolamentum Silver Band beside a still-warm taper, though word of the uninvited intrusion cools the ostal’s trust.',
        choices: [{ label: 'Claim the Consolamentum Silver Band & slip downstairs', next: null }],
      },
    },
  },
  {
    id: 'dlg_poi_15_cellar', npcId: 'poi_smuggler_cellar', npcName: 'Smuggler’s Cellar Tunnel',
    title: 'Cava Sosterranha — Bypass Passage', location: 'Subterranean Vault', accent: '#38bdf8', startNode: 'n0',
    nodes: {
      n0: {
        speaker: 'Smuggler’s Cellar Tunnel', mood: 'Subterranean',
        text: 'Beneath propped oak timbers, worn limestone steps descend past wine tuns and aging tomme wheels into a narrow rock-cut smuggler’s bypass running cleanly underneath town walls and road cordons.',
        choices: [
          { label: 'Take the underground bypass tunnel to the paired exit', tag: 'Two-Way Tunnel', next: 'n_travel' },
          { label: 'Rummage the cellar shelf for aged provisions', tag: 'Provisions', next: 'n_cheese' },
          { label: 'Close the trapdoor and stay here', next: null },
        ],
      },
      n_travel: {
        speaker: 'Smuggler’s Cellar Tunnel', mood: 'Quiet',
        text: 'Lantern low, your company threads the damp karst tunnel unseen by Bishop Fournier’s guards and emerges safely on the far side of the walls.',
        choices: [{ label: 'Emerge through the paired cellar hatch', next: null }],
      },
      n_cheese: {
        speaker: 'Smuggler’s Cellar Tunnel', mood: 'Savory',
        text: 'You tuck away an aged mountain ewe-cheese wheel and a flask of claret tucked behind the barrel staves.',
        choices: [{ label: 'Pack the cellar provisions', next: null }],
      },
    },
  },
  {
    id: 'dlg_poi_16_sacristy', npcId: 'poi_sacristy_burial_slab', npcName: 'Sacristy Ledger & Burial Slab',
    title: 'Sagristia & Lausa Funerària', location: 'Chapel Sacristy', accent: '#fbbf24', startNode: 'n0',
    nodes: {
      n0: {
        speaker: 'Sacristy Ledger & Burial Slab', mood: 'Reverent',
        text: 'Fresh rosemary rests upon Mengarde Clergue’s carved limestone burial slab beside an iron-bound parish register chest. At the slab’s corner, a loose priest-hole flagstone sits slightly shifted.',
        choices: [
          { label: 'Amend your names in the Parish Register Chest (-15% Suspicion)', tag: 'Register Edit', next: 'n_register', clue: 'Parish Register Amended: Striking your travelers’ tally from the Pamiers copy cools Tribunal suspicion across the valley.' },
          { label: 'Lift the loose priest-hole flagstone beside Mengarde’s slab', tag: 'Secret Flagstone', next: 'n_flagstone', clue: 'Mengarde’s Priest-Hole Cache: Beneath the altar slab lay hidden Consolamentum candles and a sealed deposition naming Arnaud Sicre as Fournier’s cobbler-spy.' },
          { label: 'Pay quiet respects and step back', next: null },
        ],
      },
      n_register: {
        speaker: 'Sacristy Ledger & Burial Slab', mood: 'Discreet',
        text: 'With steady quill and oak-gall ink, you neatly cross-index your party’s passage as orthodox pilgrims bound for Sainte-Croix—dropping Inquisition suspicion.',
        choices: [{ label: 'Close the iron-bound register chest', next: null }],
      },
      n_flagstone: {
        speaker: 'Sacristy Ledger & Burial Slab', mood: 'Uncovered',
        text: 'Beneath the shifted flagstone rests a small linen bundle containing two Beeswax Votives, silver deniers, and hidden family testimony tucked away before Bishop Fournier’s raid.',
        choices: [{ label: 'Replace the flagstone gently & keep the testimony safe', next: null }],
      },
    },
  },
];

const story = JSON.parse(fs.readFileSync(STORY_PATH, 'utf8'));
story.dialogues = story.dialogues.filter((d) => !d.id.startsWith('dlg_poi_'));
story.dialogues.push(...POI_DIALOGUES);
fs.writeFileSync(STORY_PATH, JSON.stringify(story, null, 2) + '\n');
if (fs.existsSync(path.dirname(PUB_STORY_PATH))) fs.writeFileSync(PUB_STORY_PATH, JSON.stringify(story, null, 2) + '\n');
console.log(`BUILD_POI_STORY_OK | dialogues=${story.dialogues.length} | books=${story.books.length} | quests=${story.quests.length}`);
