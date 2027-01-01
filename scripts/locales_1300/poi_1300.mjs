/**
 * Authentic c. 1300 Middle English (enm) & Old Occitan (oci) translations
 * for all 16 interactive World & Interior POIs, 11 new items, 8 signature recipes,
 * 39 placed overworld POI labels, and 8 branching `dlg_poi_*` dialogue vignettes.
 */

export const POI_EXACT_PAIRS_1300 = [
  // 11 New Items (Names, Descriptions & Passives)
  ['Consolamentum Silver Band', 'Consolamentum Silver Ryng', 'Anèl d’Argent del Consolamentum'],
  ['Hidden Parfait keepsake from a Montaillou false-wall solier: steadies both blade and conscience.', 'Yhid Parfait tokene of a Montaillou fals-wal solier: stedeþ boþe blade and conscience.', 'Relíquia de Perfèch amagada dins un solier de Montalhon: aferma l’espasa e la consciéncia.'],
  ['Reduces Tribunal Suspicion gains and wards against Hexed.', 'Lesseþ Tribunal Mystrust and wardeþ ayens Yhexed.', 'Mèrma la Mefisança del Tribunal e para contra Emascada.'],
  ['Pyrenean Beeswax Votive', 'Pyrenean Beeswax Taper', 'Ciri de Cera d’Abelha Pirenenca'],
  ['Pure mountain beeswax taper: offer at any Wayside Oratoire (-14% Suspicion) or burn to heal 18 HP & cleanse Hexed.', 'Clene hill-beeswax taper: offre at any Weyside Oratoire (-14% Mystrust) or brenne to hele 18 LYFE & clense Yhexed.', 'Ciri pur de montanha: ofritz a un Oratòri del Camin (-14% Mefisança) o cremats per garir 18 PV e purgar Emascada.'],
  ['Salted Transhumance Ration', 'Ysalted Dryve-Wey Vitaille', 'Racion Salada de Transumància'],
  ['Aragon-salted mountain mutton & rye journey pack: restores 32 HP, +1 Move, and hearty vigor.', 'Aragoun-salted hill-motoun & rye fare-pak: heleþ 32 LYFE, +1 Paas, and herty vigour.', 'Moton salat d’Aragon e pan de segle de camin: restaura 32 PV, +1 Pas e vigor.'],
  ['Honeyed Hearth-Cake', 'YHonyed Herþ-Cake', 'Còca del Lar al Mèl'],
  ['Warm communal-oven rye cake glazed with Pyrenean honey: restores 28 HP & +2 Attack.', 'Warm toun-oven rye cake yglazed wiþ Pyrenean hony: heleþ 28 LYFE & +2 Smyt.', 'Còca cauda de segle del forn comunal glacada de mèl: restaura 28 PV e +2 Atac.'],
  ["Fadas' Moss-Dew Draught", 'Fadas Mosse-Dewe Draught', 'Beure de Rosada de las Fadas'],
  ['Luminous spring-moss philter brewed from a Font de las Fadas: restores 38 HP, cleanses all statuses & +1 Move.', 'Schynyng welle-mosse drynk ybrewed at Font de las Fadas: heleþ 38 LYFE, clenseþ alle bales & +1 Paas.', 'Filtre de mossa lusenta de la Font de las Fadas: restaura 38 PV, purga tot mal e +1 Pas.'],
  ["Poacher's Weighted Snare", 'Pocheres Yweyghted Snare', 'Trapa Pesada de Caçaire'],
  ['Throw (Rng 5): Springs a barbed deadfall snare dealing 8 dmg and Rooting foes in place for 2 turns!', 'Caste (Reche 5): Spryngeþ a barbed falle-snare doyng 8 harm and Roting foos for 2 tornes!', 'Gèt (Port. 5): Deslarga una trapa barbada fasent 8 dmg e Enraïçant los enemics per 2 torns!'],
  ['Black-Pine Kiln Charcoal', 'Blak-Pyn Kylne Charcole', 'Carbon de Pin Negre de Carbonièra'],
  ['Dense smokeless charcoal raked from forest carbonièra turf kilns; prized for refined pitch and traps.', 'Þik smokeles charcole yraked of wode carbonièra kylnes; yprised for pich and snares.', 'Carbon espés sens fum tirat de las carbonièras del bòsc; estimat per la pega e las trapas.'],
  ['Aragon Rock-Salt Block', 'Aragoun Rok-Salt Clod', 'Blòc de Sal de Ròca d’Aragon'],
  ['Crystalline Pyrenean trade salt smuggled over the high passes for curing rations and fulling indigo wool.', 'Clere Pyrenean chepyng-salt ysmugled over þe hye passes for saltyng vitaille and fullyng yndigo wolle.', 'Sal cristalina passada en contrabanda pels pòrts nauts per salar las racions e folar la lana.'],
  ['Pyrenean Honeycomb & Beeswax', 'Pyrenean Honycomb & Beeswax', 'Brèsca de Mèl e Cera Pirenenca'],
  ['Fragrant lavender-blossom wax harvested from village bee-bole skeps for votives and glazed hearth cakes.', 'Swete lavendre-blosme wax ygadered of toun bee-hyves for tapers and honyed cakes.', 'Cera perfumada d’espic culhida dins los apièrs de pèira pels ciris e las còcas al mèl.'],
  ["Fadas' Spring-Moss", 'Fadas Welle-Mosse', 'Mossa de Font de las Fadas'],
  ['Dew-pearled moss gathered at pre-Christian dolmen springs; core reagent of Fadas’ Dew Draughts.', 'Dewe-perled mosse ygadered at olde dolmen-welles; herte-herbe of Fadas Dewe Draughtes.', 'Mossa perlada de rosada culhida a las fonts dels dolmens; basa del Beure de las Fadas.'],
  ["Salt-Factor's Silver Seal-Ring", 'Salt-Factoures Silver Sel-Ryng', 'Anèl-Sagèl d’Argent del Salinièr'],
  ['Dropped beside a sabotaged Aragon salt cart; stamped with a shepherd-crook and Pyrenean bell.', 'Ydropped biside a ybroken Aragoun salt-carte; ystamped wiþ a scheperdes crok and belle.', 'Tombat prèp d’una carreta de sal sabotada; marcat d’un baston de pastre e d’una esquila.'],

  // 8 New Signature Recipes
  ['Pyrenean Beeswax Votives', 'Pyrenean Beeswax Tapers', 'Ciris de Cera Pirenenca'],
  ["Fadas' Moss-Dew Draught", 'Fadas Mosse-Dewe Draught', 'Beure de Rosada de las Fadas'],
  ['Salted Transhumance Rations', 'Ysalted Dryve-Wey Vitailles', 'Racions Saladas de Transumància'],
  ['Honeyed Communal Hearth-Cake', 'YHonyed Toun-Oven Cake', 'Còca del Forn Comunal al Mèl'],
  ['Indigo-Fulled Lavoir Mantle', 'Yndigo-Yfulled Lavoir Mantel', 'Mantèl Folar d’Indigo al Lavador'],
  ['Waxed Mountain Bearhide Cloak', 'YWaxed Hill Bere-Hyde Cloke', 'Capa de Pèl d’Ors Encerada'],
  ['Kiln-Refined Charcoal Pitch', 'Kylne-Ycleansed Charcole Pich', 'Pega Afina de Carbon de Carbonièra'],
  ["Barbed Poacher's Snare", 'Barbed Pocheres Snare', 'Trapa Barbada de Caçaire'],

  // 39 Overworld POI Instance Labels + Interior POI Labels
  ['Valfoix East Road-Cordon', 'Valfoix Est Wey-Bar', 'Barratge d’Èst de Valfois'],
  ['Camurac Frontier Road-Cordon', 'Camurac Marche Wey-Bar', 'Barratge de la Frontièra de Camurac'],
  ['Ax-les-Thermes Road-Cordon', 'Ax-les-Thermes Wey-Bar', 'Barratge del Camin d’Acs'],
  ['Crossroads Charcoal Kiln', 'Wey-Metyng Charcole Kylne', 'Carbonièra del Caforcs'],
  ['Comus Beechwood Charcoal Kiln', 'Comus Beche-Wode Charcole Kylne', 'Carbonièra del Faget de Comus'],
  ['Gorges Charcoal-Burner Kiln', 'Gorges Charcole-Brennere Kylne', 'Carbonièra de las Gòrjas'],
  ['Shepherd Pass Hollow Beech', 'Scheperdes Pas Holwe Beche', 'Fau Cava del Pòrt dels Pastres'],
  ['Pine Crossroads Hollow Beech', 'Pyn Wey-Metyng Holwe Beche', 'Fau Cava dels Pins'],
  ['Montségur Parfait Hollow Beech', 'Montségur Parfait Holwe Beche', 'Fau Cava dels Perfèchs de Montsegur'],
  ['Font de las Fadas Dolmen', 'Font de las Fadas Dolmen', 'Dolmen de la Font de las Fadas'],
  ['Comus Fairy Moss-Spring', 'Comus Fadas Mosse-Welle', 'Font de las Fadas de Comus'],
  ['Frau Glen Dolmen Spring', 'Frau Dale Dolmen-Welle', 'Font del Dolmen de la Frau'],
  ['High-Pass Poacher Deadfall', 'Hye-Pas Pocheres Falle-Trappe', 'Trapa del Caçaire del Pòrt Naut'],
  ['Watchtower Crag Bear-Hollow', 'Wacche-Tour Crag Bere-Holwe', 'Cava d’Ors del Puèg de Garda'],
  ['Crossroads Timber Deadfall', 'Wey-Metyng Tymbre Falle-Trappe', 'Trapa de Bòsc del Caforcs'],
  ['Switchback Wayside Oratoire', 'Wyndyng-Wey Oratoire', 'Oratòri del Camin dels Torns'],
  ['Prades Pilgrim Oratoire', 'Prades Pilgrym Oratoire', 'Oratòri dels Pelegrins de Pradas'],
  ['Sainte-Croix Road Oratoire', 'Seinte-Croix Wey Oratoire', 'Oratòri del Camin de Santa Crotz'],
  ['Camurac Overturned Salt Cart', 'Camurac Yturned Salt-Carte', 'Carreta de Sal Capvirada de Camurac'],
  ['Gorges Sabotaged Salt Cart', 'Gorges Ybroken Salt-Carte', 'Carreta de Sal Sabotada de las Gòrjas'],
  ['Switchback Wrecked Mule Cart', 'Wyndyng-Wey Ybroken Mule-Carte', 'Carreta de Mula Trencada dels Torns'],
  ['Transhumance Spring-Trough', 'Dryve-Wey Welle-Trough', 'Abeurador de Transumància'],
  ['Comus Shepherd Tally Cairn', 'Comus Scheperdes Talye-Cairn', 'Cairn de Talhas de Comus'],
  ['Montaillou Upper Drove Trough', 'Montaillou Over Dryve-Trough', 'Abeurador Naut de Montalhon'],
  ['Montaillou Communal Bread Oven', 'Montaillou Toun Bred-Oven', 'Forn Comunal de Montalhon'],
  ['Prades Communal Bread Oven', 'Prades Toun Bred-Oven', 'Forn Comunal de Pradas'],
  ['Ax-les-Thermes Communal Oven', 'Ax-les-Thermes Toun Oven', 'Forn Comunal d’Acs'],
  ['Valfoix Roofed Wash-House', 'Valfoix Yroofed Wasshe-Hous', 'Lavador Cobèrt de Valfois'],
  ['Millstream Wool-Fulling Lavoir', 'Mille-Broke Wolle-Lavoir', 'Lavador de Lana del Molin'],
  ['Ax Thermal Wash-House', 'Ax Hot-Welle Wasshe-Hous', 'Lavador Termal d’Acs'],
  ['Montaillou Confiscated Ostal', 'Montaillou Yseised Ostel', 'Ostal Confiscat de Montalhon'],
  ['Valfoix Sealed Heretic Yard', 'Valfoix Yseled Eretyk Yerd', 'Cort Sagelada d’Eretge de Valfois'],
  ['Prades Boarded Heretic Ostal', 'Prades Yborded Eretyk Ostel', 'Ostal Barrat d’Eretge de Pradas'],
  ['Montaillou Colombier & Apiary', 'Montaillou Dove-Tour & Bee-Wal', 'Colombièr e Apièr de Montalhon'],
  ['Wheat Farms Dovecote & Skeps', 'Whete-Fermes Dove-Tour & Hyves', 'Colombièr e Bornhons dels Blats'],
  ['Prades Stone Colombier & Apiary', 'Prades Stoon Dove-Tour & Bee-Wal', 'Colombièr de Pèira e Apièr de Pradas'],
  ['Valfoix Ravine Smuggler Hatch', 'Valfoix Cleve Smugler-Hacche', 'Trapa de Contrabandièr del Ravin de Valfois'],
  ['Montaillou Ravine Smuggler Hatch', 'Montaillou Cleve Smugler-Hacche', 'Trapa de Contrabandièr del Ravin de Montalhon'],
  ['Camurac Frontier Smuggler Hatch', 'Camurac Marche Smugler-Hacche', 'Trapa de Contrabandièr de Camurac'],
  ['Valfoix Tavern Smuggler Trapdoor', 'Valfoix Taverne Smugler-Trappedore', 'Trapa de Contrabandièr de la Tavèrna de Valfois'],
  ['Montaillou Ostal Smuggler Trapdoor', 'Montaillou Ostel Smugler-Trappedore', 'Trapa de Contrabandièr de l’Ostal de Montalhon'],
  ['Camurac Post Smuggler Trapdoor', 'Camurac Post Smugler-Trappedore', 'Trapa de Contrabandièr del Pòst de Camurac'],

  // POI Action Cards & Workstation Banner Strings
  ['Smithing Station', 'Smiþyng Stede', 'Estacion de Farga'],
  ['Herbalism & Blessing', 'Herbe-Craft & Benysoun', 'Erboristeria e Benediccion'],
  ['Votive Sanctuary', 'Taper-Halwe', 'Santuari Votiu'],
  ['Shepherd Waystation', 'Scheperdes Reste-Stede', 'Etapa dels Pastres'],
  ['Cooking Station', 'Cokyng Stede', 'Estacion de Cosina'],
  ['Woolcraft Station', 'Wollecraft Stede', 'Estacion de Lana'],
  ['Herbalism & Counter-Play', 'Herbe-Craft & Wyle', 'Erboristeria e Rusa'],
  ['Ostal Hearth Station', 'Ostel Foganha Stede', 'Estacion de la Foganha'],
  ['Station Bonus', 'Stede-Mede', 'Bònus d’Estacion'],
  ['(Station Free!)', '(Stede Free!)', '(Estacion Gratís!)'],
  ['Active World Workstation:', 'Werk-Stede Now Open:', 'Estacion del Mond Activa:'],
  ['Rake Black-Pine Charcoal', 'Rake Blak-Pyn Charcole', 'Rastelar de Carbon de Pin Negre'],
  ['Use Kiln-Side Smithing Hearth', 'Use Kylne-Side Smiþyng Herþ', 'Usar la Farga de la Carbonièra'],
  ['Tie Offering Ribbon — Fadas’ Grace', 'Knytte Offryng Riband — Fadas Grace', 'Nosar un Riban — Gràcia de las Fadas'],
  ['Harvest Fadas’ Spring-Moss', 'Gadere Fadas Welle-Mosse', 'Culhir de Mossa de las Fadas'],
  ['Brew at the Dolmen Spring', 'Brewe at þe Dolmen-Welle', 'Brasar a la Font del Dolmen'],
  ['Rest Under Pilgrim Eaves', 'Reste Under Pilgrym Eves', 'Repausar jos l’Abric dels Pelegrins'],
  ['Inspect Carved Pilgrim Marks', 'Beholde Ycorven Pilgrym Merkes', 'Espinchar las Marcas dels Pelegrins'],
  ['Chip Aragon Rock-Salt', 'Hewe Aragoun Rok-Salt', 'Talhar de Sal de Ròca d’Aragon'],
  ['Drink Cold Mountain Spring', 'Drynke Cold Hill-Welle', 'Beure a la Font Freda de Montanha'],
  ['Read Shepherd Tally-Sticks (Talhas)', 'Rede Scheperdes Talye-Stikkes', 'Legir las Talhas dels Pastres'],
  ['Bake at the Communal Bread Oven', 'Bake at þe Toun Bred-Oven', 'Còser al Forn Comunal'],
  ['Share Warm Rye Loaf', 'Dele Warm Rye-Lof', 'Partejar un Pan Caud de Segle'],
  ['Listen to Oven-Bench Gossip', 'Herke Oven-Benche Talyng', 'Escotar los Parlars del Forn'],
  ['Full & Stitch at the Stone Lavoir', 'Fulle & Sowe at þe Stoon Lavoir', 'Folar e Còser al Lavador de Pèira'],
  ['Gather Washed Pyrenean Fleece', 'Gadere Ywasshen Pyrenean Flees', 'Culhir de Velon Lavat Pirenenc'],
  ['Overhear Laundress Whispers', 'Herke Wasshe-Wyves Whispers', 'Escotar las Murmuras de las Bugadièras'],
  ['Harvest Honeycomb & Beeswax', 'Gadere Honycomb & Beeswax', 'Culhir de Brèsca e Cera d’Abelha'],
  ['Prepare Beeswax Votives & Tinctures', 'Make Beeswax Tapers & Drynkes', 'Aprèstar Ciris de Cera e Tincturas'],
  ['Intercept Pamiers Carrier Pigeon', 'Take Pamiers Messenger-Dove', 'Interceptar lo Colom de Pàmias'],
  ['Cook Over the Foganha Cauldron', 'Coke Over þe Foganha Caudroun', 'Cosinar al Pairòl de la Foganha'],
  ['Free Fireside Supper (Well-Fed)', 'Free Herþ-Soper (Wel-Yfed)', 'Sopar Gratís del Lar (Ben-Nourrit)'],
];

export const POI_DIALOGUES_1300 = {
  enm: {
    dlg_poi_02_beech: {
      npcName: 'Holwe Grete Beche', title: 'Arbre dels Parfaits — Yhid Hord', location: 'Pyrenean Wodes',
      nodes: {
        n0: {
          speaker: 'Holwe Grete Beche', mood: 'Husshed',
          text: 'A cleft olde beche leneþ over a mossy stoon yscratched wiþ a faint white chalk dove. In þe derk holwe liþ a loos slate schelf—an Occitan yhid hord yleft for ytrusted frendes of þe osteles.',
          choices: [
            { label: 'Yive þe Ytrusted-Kyn talye-syne & lifte þe oyle-skyn sachel', tag: 'Ytrusted Kyn', clue: 'Holwe Beche Hord: Ywrapped bille nameþ a midnight solier redyng inne Montaillou Fort & Lizier osteles for Herþ-Sworn kyn.' },
            { label: '[Forest-Warder] Trace þe chalk dove & fresshe fote-steppes aboute þe rotes', tag: 'Forest-Warder', clue: 'Warder Bark-Syne: Bon Homme scoutes slipped norþ toward Montségur beryng beeswax tapers and rok-salt.' },
            { label: 'Leve þe holwe untroubled' },
          ],
        },
        n_cache: {
          speaker: 'Holwe Grete Beche', mood: 'Prive',
          text: 'Beneþe þe slate liþ a waxed oyle-skyn sachel holdyng Pyrenean beeswax, hill-rue, silver deniers, and a cyphred bille preisyng þo þat kepen feiþ wiþ þe toun herþes.',
          choices: [{ label: 'Putte þe hord in sachel & sette þe slate ayen' }],
        },
        n_ranger: {
          speaker: 'Holwe Grete Beche', mood: 'Scharp Eye',
          text: 'Þi wode-eye spyeþ þe yhid noche under þe rote wiþouten ostel-word. Þou fyndest a Beeswax Taper and Fadas Welle-Mosse yleft for passyng gydes.',
          choices: [{ label: 'Stowe þe vitailles & brushe awey þi steppes' }],
        },
      },
    },
    dlg_poi_04_deadfall: {
      npcName: 'Pocheres Falle-Trappe', title: 'Trapa del Caçaire — Bere-Clauwe Holwe', location: 'Hill Tymbre-Lyne',
      nodes: {
        n0: {
          speaker: 'Pocheres Falle-Trappe', mood: 'Strayned',
          text: 'A hevy yweyghted tymbre falle-trappe hangeþ over a rok-salt bayt biside clauwe-scarred lym-stoon. Biside þe busshes, a scheperdes patou hound whympereþ wiþ his pawe ycaught in a hemp snare—while depe growles sounen from þe crag.',
          choices: [
            { label: 'Unarme þe falle-trappe & take Pocheres Snares', tag: 'Salvage' },
            { label: 'Cutte loos þe ytrapped scheperdes hound (Maury Trust +15)', tag: 'Mercy', clue: 'Yfreed Patou Hound: Þe coler-belle bereþ Ostel Maurys stampe—Pierres scheperdes schulen remembre þis kyndnesse.' },
            { label: 'Bayte þe salt-log & drawe out þe Grete Crag-Bere!', tag: 'Wayte' },
            { label: 'Steppe bak stille from þe holwe' },
          ],
        },
        n_disarm: {
          speaker: 'Pocheres Falle-Trappe', mood: 'Slygh',
          text: 'Þou wedgest þe trip-pyn, lowest þe hevy ook-log saufly, and coylest two barbed yren-weyghted snares—redy to rote chargyng foos in fight.',
          choices: [{ label: 'Stowe þe 2× Pocheres Yweyghted Snares' }],
        },
        n_hound: {
          speaker: 'Pocheres Falle-Trappe', mood: 'Þankful',
          text: 'Þe grete white Pyrenean hound likkeþ þi gauntlet, schakeþ his pawe, and lepeþ doun þe pasture-wey toward Montaillou and Prades.',
          choices: [{ label: 'Beholde þe hound renne saufly hom' }],
        },
        n_bear: {
          speaker: 'Grete Crag-Bere', mood: 'Wode',
          text: 'A huge scar-flanked crag-bere bresteþ out of þe karst holwe, jawes snappyng for þe salt-log! Slayyng þe best schal yelde prized Bere-Hyde armure.',
          choices: [{ label: 'Drawe stel — fight þe Grete Crag-Bere!', tag: 'Fight' }],
        },
      },
    },
    dlg_poi_05_cordon: {
      npcName: 'Inquisicioun Cordon Serjaunt', title: 'Barratge del Tribunal — Wey-Bar', location: 'Pyrenean Hye-Wey',
      nodes: {
        n0: {
          speaker: 'Inquisicioun Cordon Serjaunt', mood: 'Sterne',
          text: 'Þe rede counter-weyghted tol-bar crekeþ under Bisshop Jacques Fourniers crymsoun penoun. A halberdier steppeþ forþ from þe stoon boþe, lokyng scharply at youre wey-steyned clokes biside þe nayled yelwe-cros bordes.',
          choices: [
            { label: 'Schewe Sauf-Conduit / Ostel Clergue Writ / Yelwe-Cros Disguyse', tag: 'Sauf Passage' },
            { label: 'Paye þe 18g hye-wey tol & passe stille', tag: '18g Tol' },
            { label: '[Slygh-Fote / Night Curfew] Slippe bihinde þe boþe & blotte youre names from þe rolle (-12% Mystrust)', tag: 'Sabotage', clue: 'Cordon Rolle Yblotted: Fourniers wey-clerk listed þre smugler cleve-hacches outsid toun walles.' },
            { label: 'Breke þe cordon — venquisshe þe warde & seise þe Confiscacioun Coffre! (+25% Mystrust)', tag: 'Fight' },
            { label: 'Steppe bak from þe tol-bar' },
          ],
        },
        n_pass: {
          speaker: 'Inquisicioun Cordon Serjaunt', mood: 'Mesured',
          text: 'Þe serjaunt biholdeþ þi wax sel and noddeþ schortly. "Passe þurgh, wayfarer—and mynde þe curfew belles whan eve falleþ."',
          choices: [{ label: 'Go forþ along þe hye-wey' }],
        },
        n_toll: {
          speaker: 'Inquisicioun Cordon Serjaunt', mood: 'Gredy',
          text: 'Silver deniers clynken in þe yren tol-box. Þe clerk scratcheþ a mark in his rolle and waveþ þi companye past.',
          choices: [{ label: 'Go forþ on þi wey' }],
        },
        n_sabotage: {
          speaker: 'Inquisicioun Cordon Serjaunt', mood: 'Unwar',
          text: 'While brasyer smoke drifteþ over þe wey, þou smerest wet asshe over þe parchemyn somouns-liste—colyng Tribunal mystrust er slippyng bak into schadowe.',
          choices: [{ label: 'Slippe awey unseen' }],
        },
        n_fight: {
          speaker: 'Inquisicioun Cordon Serjaunt', mood: 'Foeful',
          text: '"Tresoun ayens þe Holi Office of Pamiers! Blowe þe horn—seise hem!" Venquisshyng þe warde schal open þis bar for ay and unlocke þe Yren Confiscacioun Coffre.',
          choices: [{ label: 'Strike þe Cordon Warde!', tag: 'Fight' }],
        },
      },
    },
    dlg_poi_07_cart: {
      npcName: 'Yturned Salt-Carte', title: 'Carreta Trencada — Ybroken Wrak', location: 'Hill Pas Wey',
      nodes: {
        n0: {
          speaker: 'Yturned Salt-Carte', mood: 'Mystrustful',
          text: 'A mule-carte liþ ytipped ayens a mossy stoon, its axel clenely ysawed half-þurgh. Yspilled Aragoun rok-salt dusteþ þe claret podel—and schynyng under þe craked whel liþ a hevy silver sel-ryng ystamped wiþ a scheperdes crok and belle.',
          choices: [
            { label: 'Beholde þe ysawed axel & take þe Silver Sel-Ryng', tag: 'Seche', clue: 'Ybroken Salt-Carte: Somman sawed þe axel er þe wyndyng-wey. Þe ydropped Silver Sel-Ryng bereþ a scheperdes crok and belle—Pierre Maury or þe Prades Taverner wolde knowe its lord.' },
            { label: 'Take unbroken Aragoun Rok-Salt cloddes (+2 Mater)', tag: 'Salvage' },
            { label: 'Leve þe wrak bihinde' },
          ],
        },
        n_ring: {
          speaker: 'Yturned Salt-Carte', mood: 'Token Yfounde',
          text: 'Þou wypest claret from þe Salt-Factoures Silver Sel-Ryng and puttest it in þi pouch. No brigand leveþ salt bihinde by chaunce—somman wolde þis lade ystayed er Pamiers clerkes camen.',
          choices: [{ label: 'Kepe þe Silver Sel-Ryng to schewe Pierre Maury or þe Prades Taverner' }],
        },
        n_salt: {
          speaker: 'Yturned Salt-Carte', mood: 'Redy',
          text: 'Þou pryest two drye clere cloddes of Aragoun rok-salt free from þe canevas sakkes.',
          choices: [{ label: 'Pakke þe 2× Aragoun Rok-Salt Cloddes' }],
        },
      },
    },
    dlg_poi_11_confiscated: {
      npcName: 'Yseised Eretyk Ostel', title: 'Ostal Confiscat — Bisshopes Sel', location: 'Parisshe Lane',
      nodes: {
        n0: {
          speaker: 'Yseised Eretyk Ostel', mood: 'Grym',
          text: 'Hevy cros-bordes barren þe ook dore under a crymsoun-yseled Latyn confiscacioun writ ysigned by Bisshop Jacques Fournier. Biside þe þresshold, a celer-schutere stondeþ scarsely ajar.',
          choices: [
            { label: 'Rede þe Latyn confiscacioun writ by daylight', tag: 'Daylight', clue: 'Confiscacioun Writ: Þe housholdes silver keep-sakes and lomes weren yseised til Pamiers witnesse—only to be reached under Night Curfew.' },
            { label: '[Night Curfew] Prye þe ajar celer-schutere & redde kyn-heirlomes', tag: 'Night Curfew' },
            { label: 'Steppe bak er þe wacche take hede' },
          ],
        },
        n_writ: {
          speaker: 'Yseised Eretyk Ostel', mood: 'Solemne',
          text: 'Þe parchemyn telleþ yseised schepe, herþ-ketles, and lyne coffres. Comyng ayen under Night Curfew (20:30–05:30) wolde lete þee redde þe kynnes yhid keep-sakes—so no toun-warde spye þee.',
          choices: [{ label: 'Note þe kyn-name and go forþ' }],
        },
        n_heist: {
          speaker: 'Yseised Eretyk Ostel', mood: 'Stelþe',
          text: 'Under schadowe of curfew derknesse, þou slippest þe celer-lacche and reddest þe kynnes yhid heirlome-coffre—wynnyng depe þank þurgh þe ostel.',
          choices: [{ label: 'Slippe bak into þe lane wiþ þe yredded keep-sakes' }],
        },
      },
    },
    dlg_poi_14_solier: {
      npcName: 'Fals-Wal Solier Hay-Lofte', title: 'Amagatall del Solier — Parfait Hydyng', location: 'Ostel Over Lofte',
      nodes: {
        n0: {
          speaker: 'Fals-Wal Solier Hay-Lofte', mood: 'Prive',
          text: 'Bihinde ystacked hay-bales, a yhid ook plank-wal conceleþ a narwe yren lacche. Faint candel-light and þe murmur of Occitan scripture seepen þurgh þe tymbre seam.',
          choices: [
            { label: '[Herþ-Sworn Trust >= 75] Yive þe midnight knok & entre þe Parfait redyng-lofte', tag: 'Herþ-Sworn', clue: 'Solier Consolamentum Profe: Yhid witnesses swore Montaillous osteles never served þe Covines Blake Herþ.' },
            { label: '[Slygh-Fote] Pykke þe yhid plank-lacche unboden (-10 Ostel Trust)', tag: 'Slygh-Fote', clue: 'Solier Halwe Yfounde: Þou foundest þe yhid Gospel lecterne and Consolamentum tokene bihinde þe hay-lofte wal.' },
            { label: 'Leve þe fals wal yseled' },
          ],
        },
        n_open: {
          speaker: 'Yhid Bon Homme', mood: 'Reverent',
          text: '"Pees to þi hous, Herþ-Sworn frend." Þe eldre leyþ þe Consolamentum Silver Ryng in þi palm and deleþ peesful witnesse cleryng þe tounes gode name.',
          choices: [{ label: 'Take þe Consolamentum Silver Ryng & close þe lofte stille' }],
        },
        n_rogue: {
          speaker: 'Fals-Wal Solier Hay-Lofte', mood: 'Astoneyd',
          text: 'Þe lacche yeldeþ to þi pykke wiþ a soft clik. Þe lofte stondeþ hastily yleft—levyng þe Consolamentum Silver Ryng biside a warm taper, þough tiding of þe unboden entre coleþ þe osteles trust.',
          choices: [{ label: 'Take þe Consolamentum Silver Ryng & slippe doun' }],
        },
      },
    },
    dlg_poi_15_cellar: {
      npcName: 'Smugleres Celer-Tunnel', title: 'Cava Sosterranha — By-Pas Wey', location: 'Underground Voute',
      nodes: {
        n0: {
          speaker: 'Smugleres Celer-Tunnel', mood: 'Underground',
          text: 'Beneþe ypropped ook tymbres, worn lym-stoon steppes goon doun past wyn-tonnes and olde tomme-wheles into a narwe rok-cut smugleres by-pas rennyng clenely under toun walles and wey-bars.',
          choices: [
            { label: 'Take þe underground by-pas tunnel to þe ypaired out-gate', tag: 'Two-Wey Tunnel' },
            { label: 'Seche þe celer-schelf for olde vitailles', tag: 'Vitailles' },
            { label: 'Close þe trappedore and abyde here' },
          ],
        },
        n_travel: {
          speaker: 'Smugleres Celer-Tunnel', mood: 'Stille',
          text: 'Lanterne lowe, þi companye þredeþ þe damp karst tunnel unseen by Bisshop Fourniers wardes and comeþ out saufly on þe fer side of þe walles.',
          choices: [{ label: 'Come out þurgh þe ypaired celer-hacche' }],
        },
        n_cheese: {
          speaker: 'Smugleres Celer-Tunnel', mood: 'Savory',
          text: 'Þou tukkest awey an olde hill ewe-chese whel and a flasket of claret yhid bihinde þe barel-staves.',
          choices: [{ label: 'Pakke þe celer vitailles' }],
        },
      },
    },
    dlg_poi_16_sacristy: {
      npcName: 'Sacristie Rolle & Grave-Stoon', title: 'Sagristia & Lausa Funerària', location: 'Chapele Sacristie',
      nodes: {
        n0: {
          speaker: 'Sacristie Rolle & Grave-Stoon', mood: 'Reverent',
          text: 'Fresshe rosmarye resteþ on Mengarde Clergues ycorven lym-stoon grave-slab biside an yren-bound parisshe registre coffre. At þe slabbes corner, a loos prest-hole flag-stoon sitteþ somdel yschifted.',
          choices: [
            { label: 'Amende youre names in þe Parisshe Registre Coffre (-15% Mystrust)', tag: 'Registre Edit', clue: 'Parisshe Registre Yamended: Strykyng þi weyfarer-talye from þe Pamiers copy coleþ Tribunal mystrust þurgh þe dale.' },
            { label: 'Lifte þe loos prest-hole flag-stoon biside Mengardes slab', tag: 'Prive Stoon', clue: 'Mengardes Prest-Hole Hord: Beneþe þe auter-slab leyen yhid Consolamentum tapers and a yseled witnesse namyng Arnaud Sicre as Fourniers cobelere-spye.' },
            { label: 'Do stille reverence and steppe bak' },
          ],
        },
        n_register: {
          speaker: 'Sacristie Rolle & Grave-Stoon', mood: 'Wyse',
          text: 'Wiþ stede penne and ook-galle ynke, þou clenely wrytest þi companyes passage as riht-beleved pilgrymes bound for Seinte-Croix—lessyng Inquisicioun mystrust.',
          choices: [{ label: 'Close þe yren-bound registre coffre' }],
        },
        n_flagstone: {
          speaker: 'Sacristie Rolle & Grave-Stoon', mood: 'Uncovered',
          text: 'Beneþe þe yschifted flag-stoon liþ a smal lyne bundel holdyng two Beeswax Tapers, silver deniers, and yhid kyn-witnesse ytukked awey er Bisshop Fourniers rode.',
          choices: [{ label: 'Sette þe flag-stoon softly ayen & kepe þe witnesse sauf' }],
        },
      },
    },
  },
  oci: {
    dlg_poi_02_beech: {
      npcName: 'Fau Cava Gigant', title: 'Arbre dels Parfaits — Amagatal', location: 'Bòsques dels Pirenèus',
      nodes: {
        n0: {
          speaker: 'Fau Cava Gigant', mood: 'Calat',
          text: 'Un vièlh fau fendut se clina sus un ròc mossut marcat d’una colomba blanca de greda. Dins la cava escura repausa una lausa mòbla—un amagatal occitan daissat pels amics fisables dels ostals.',
          choices: [
            { label: 'Donar lo senhal de Parent Fisable e levar lo saquet d’òli', tag: 'Parent Fisable', clue: 'Amagatal del Fau Cava: Una nòta nomena una velhada de solier dins los ostals Fort e Lizier de Montalhon pels Jurats del Lar.' },
            { label: '[Cassador] Seguir la colomba de greda e las piadas frescas a las raices', tag: 'Cassador', clue: 'Marca de Bòsc: Los guidas dels Bons Òmes son partits cap al nòrd vèrs Montsegur amb ciris de cera e sal de ròca.' },
            { label: 'Daissar la cava en patz' },
          ],
        },
        n_cache: {
          speaker: 'Fau Cava Gigant', mood: 'Secrèt',
          text: 'Jos la lausa repausa un saquet encerat amb cera d’abelha, ruda de montanha, denièrs d’argent e una nòta chifrada lausant los que gardan fe als lars del vilatge.',
          choices: [{ label: 'Prendre l’amagatal e tornar plaçar la lausa' }],
        },
        n_ranger: {
          speaker: 'Fau Cava Gigant', mood: 'Agach Fin',
          text: 'Vòstre agach de bòsc descobrís l’òsca amagada jos la raiç sens senhal d’ostal. Reculhissètz un Ciri de Cera e de Mossa de las Fadas daissats pels guidas.',
          choices: [{ label: 'Garda las provisions e escafa las piadas' }],
        },
      },
    },
    dlg_poi_04_deadfall: {
      npcName: 'Trapa del Caçaire', title: 'Trapa del Caçaire — Cava d’Ors', location: 'Limita dels Bòsques',
      nodes: {
        n0: {
          speaker: 'Trapa del Caçaire', mood: 'Tengut',
          text: 'Una trapa pesada de fusta penja sus un esca de sal de ròca prèp d’un bauc arpat d’ors. Dins los boissons, un paton de pastre gemís amb la pata presa dins un lacet—mentre un gronhiment sorn monta de la cava.',
          choices: [
            { label: 'Desarmar la trapa e salvar las Trapas de Caçaire', tag: 'Recup.' },
            { label: 'Desliurar lo can de pastre pres (Fisança Mauri +15)', tag: 'Mercé', clue: 'Paton Desliurat: L’esquila del colar pòrta la marca de l’Ostal Mauri—los pastres de Pèire se ne sovendràn.' },
            { label: 'Esca la bilha de sal e far sortir l’Ors Alfa dels Bauces!', tag: 'Emboscada' },
            { label: 'Recular doçament de la cava' },
          ],
        },
        n_disarm: {
          speaker: 'Trapa del Caçaire', mood: 'Abil',
          text: 'Calatz lo clau de gatge, baissatz la bilha de garric sens risc e enrotlatz doas trapas barbadas de fèrre—prèstas a clavar los enemics en combat.',
          choices: [{ label: 'Garda las 2× Trapas Pesadas de Caçaire' }],
        },
        n_hound: {
          speaker: 'Trapa del Caçaire', mood: 'Reconeissent',
          text: 'Lo grand can blanc dels Pirenèus vos lèpa lo gantelet, secodís sa pata e corre cap als pasturals de Montalhon e Pradas.',
          choices: [{ label: 'Gaitar lo can tornar en patz a l’ostal' }],
        },
        n_bear: {
          speaker: 'Ors Alfa dels Bauces', mood: 'Feròç',
          text: 'Un ors enorme e cicatrizat giscla de la cava carstica, maissas dubèrtas cap a la sal! Lo véncer donarà una armadura de Pèl d’Ors.',
          choices: [{ label: 'Tirar l’acièr — combatre l’Ors Alfa!', tag: 'Combat' }],
        },
      },
    },
    dlg_poi_05_cordon: {
      npcName: 'Sergent del Barratge Inquisitorial', title: 'Barratge del Tribunal — Peatge', location: 'Camin Reial dels Pirenèus',
      nodes: {
        n0: {
          speaker: 'Sergent del Barratge Inquisitorial', mood: 'Sevèr',
          text: 'La barra roja de contrapés grinha jos lo penon cremesin de l’Evesque Jacme Fornièr. Un alabardièr sòrt de la garita de pèira, espinchant vòstras capas prèp dels panèls de crotz jauna.',
          choices: [
            { label: 'Presentar Salvagarda / Acte Clèrgue / Desguisament de Crotz Jauna', tag: 'Passatge Segur' },
            { label: 'Pagar lo peatge de 18g e passar en patz', tag: 'Peatge 18g' },
            { label: '[Lairon / Còbre-Fuòc] Passar darrièr la garita e tacar vòstres noms del registre (-12% Mefisança)', tag: 'Sabotatge', clue: 'Registre del Barratge Tacat: Lo clèrgue de Fornièr notava tres trapas de contrabandièrs defòra las muralhas.' },
            { label: 'Forçar lo barratge — véncer la garnison e pilhar lo Còfre de Confiscacion! (+25% Mefisança)', tag: 'Combat' },
            { label: 'Recular de la barra de peatge' },
          ],
        },
        n_pass: {
          speaker: 'Sergent del Barratge Inquisitorial', mood: 'Mesurat',
          text: 'Lo sergent espincha lo sagèl de cera e fai un signe sec. "Passatz, viatjaires—e escotatz las campanas del còbre-fuòc al ser."',
          choices: [{ label: 'Seguir lo camin' }],
        },
        n_toll: {
          speaker: 'Sergent del Barratge Inquisitorial', mood: 'Venal',
          text: 'Los denièrs d’argent tindan dins la caissa de fèrre. Lo clèrgue marca son ròtle e vos fai signe de passar.',
          choices: [{ label: 'Contunhar vòstre camin' }],
        },
        n_sabotage: {
          speaker: 'Sergent del Barratge Inquisitorial', mood: 'Sens Sabèr',
          text: 'Mentre lo fum del brasièr traversa la rota, estendètz de cendre molhada sus la lista de citacions—calmant la mefisança del Tribunal abans de tornar a l’ombra.',
          choices: [{ label: 'S’escapar sens èsser vist' }],
        },
        n_fight: {
          speaker: 'Sergent del Barratge Inquisitorial', mood: 'Ostil',
          text: '"Traïson contra lo Sant Ofici de Pàmias! Sonatz lo còrn—arrestatz-los!" Véncer la garnison dobrirà aqueste barratge per totjorn e lo Còfre de Confiscacion.',
          choices: [{ label: 'Combatre la Garnison del Barratge!', tag: 'Combat' }],
        },
      },
    },
    dlg_poi_07_cart: {
      npcName: 'Carreta de Sal Capvirada', title: 'Carreta Trencada — Carret Sabotat', location: 'Camin del Pòrt',
      nodes: {
        n0: {
          speaker: 'Carreta de Sal Capvirada', mood: 'Sospichós',
          text: 'Una carreta de mula jai capvirada contra un ròc mossut, l’aissa nettament ressada a mitat. La sal d’Aragon escampada pòlvera la mar de claret—e jos la ròda brisada lutz un anèl-sagèl d’argent marcat d’un baston de pastre e d’una esquila.',
          choices: [
            { label: 'Examinar l’aissa ressada e prene l’Anèl-Sagèl d’Argent', tag: 'Enquèsta', clue: 'Carreta de Sal Sabotada: Qualqu’un a ressat l’aissa abans los torns. L’Anèl-Sagèl pòrta un baston de pastre e una esquila—Pèire Mauri o lo Tavernièr de Pradas lo coneisserián.' },
            { label: 'Salvar los blòcs intactes de Sal d’Aragon (+2 Matèria)', tag: 'Recup.' },
            { label: 'Daissar la carreta trencada' },
          ],
        },
        n_ring: {
          speaker: 'Carreta de Sal Capvirada', mood: 'Indici Trobat',
          text: 'Eissugatz lo claret de l’Anèl-Sagèl del Salinièr e lo gardatz. Cap de brigand daissa pas la sal per azard—qualqu’un voliá retardar aqueste cargament.',
          choices: [{ label: 'Gardar l’Anèl-Sagèl per lo mostrar a Pèire Mauri o al Tavernièr de Pradas' }],
        },
        n_salt: {
          speaker: 'Carreta de Sal Capvirada', mood: 'Pratic',
          text: 'Tiratz dos blòcs secs e clars de sal de ròca d’Aragon dels sacs de tela.',
          choices: [{ label: 'Embalar los 2× Blòcs de Sal d’Aragon' }],
        },
      },
    },
    dlg_poi_11_confiscated: {
      npcName: 'Ostal Confiscat d’Eretge', title: 'Ostal Confiscat — Sagèl de l’Evesque', location: 'Carrièra de Parròquia',
      nodes: {
        n0: {
          speaker: 'Ostal Confiscat d’Eretge', mood: 'Sorn',
          text: 'De pòsts en crotz barran la pòrta de garric jos un acte latin de confiscacion sagelat de cremesin per l’Evesque Jacme Fornièr. Prèp del lindal, un contravènt de cava es entre-dubèrt.',
          choices: [
            { label: 'Legir l’acte latin de confiscacion de jorn', tag: 'De Jorn', clue: 'Acte de Confiscacion: Los bens d’argent e los telièrs de l’ostal foguèron sasits—accessibles solament jos Còbre-Fuòc.' },
            { label: '[Còbre-Fuòc] Forçar la trapa de cava e salvar los bens de familha', tag: 'Còbre-Fuòc' },
            { label: 'Recular abans que la garda vos vega' },
          ],
        },
        n_writ: {
          speaker: 'Ostal Confiscat d’Eretge', mood: 'Solemn',
          text: 'Lo pergamin lista oelhas, pairòls e còfres sasits. Tornar jos Còbre-Fuòc (20:30–05:30) permetriá de salvar las relíquias amagadas—se cap de garda vos vei pas.',
          choices: [{ label: 'Notar lo nom de l’ostal e passar' }],
        },
        n_heist: {
          speaker: 'Ostal Confiscat d’Eretge', mood: 'Furtif',
          text: 'Jos l’ombra del còbre-fuòc, dobrissètz lo ferret de cava e reculhissètz lo còfre de familha—ganhant la reconeissença pregonda de l’ostal.',
          choices: [{ label: 'Tornar dins la carrièra amb los bens salvats' }],
        },
      },
    },
    dlg_poi_14_solier: {
      npcName: 'Solier de Paret Falsa', title: 'Amagatall del Solier — Refugi dels Perfèchs', location: 'Granièr d’Ostal',
      nodes: {
        n0: {
          speaker: 'Solier de Paret Falsa', mood: 'Secrèt',
          text: 'Darrièr los faisses de fen, una paret de pòsts de garric amaga un ferret estrech. Una lutz doça de ciri e un murmuri d’Escritura occitana filtran per la fenda.',
          choices: [
            { label: '[Jurat del Lar >= 75] Picar lo còp de mièjanuèch e dintrar al solier', tag: 'Jurat del Lar', clue: 'Pròva del Solier: Los testimònis amagats confirman que las familhas de Montalhon serviguèron pas jamai la Foganha Negra.' },
            { label: '[Lairon] Crochetar lo ferret amagat sens invitacion (-10 Fisança Ostal)', tag: 'Lairon', clue: 'Refugi del Solier Descobèrt: Avètz trobat lo letril de l’Evangèli e l’Anèl del Consolamentum darrièr la paret.' },
            { label: 'Daissar la paret falsa barrada' },
          ],
        },
        n_open: {
          speaker: 'Bon Òme Amagat', mood: 'Reverent',
          text: '"Patz a vòstre ostal, amic Jurat del Lar." L’ancian pausa l’Anèl d’Argent del Consolamentum dins vòstra man e dona un testimòni de patz pel vilatge.',
          choices: [{ label: 'Acceptar l’Anèl del Consolamentum e barrar lo solier en patz' }],
        },
        n_rogue: {
          speaker: 'Solier de Paret Falsa', mood: 'Susprés',
          text: 'Lo ferret cèda amb un clic doç. Lo solier es estat quitat a la pressa—daissant l’Anèl del Consolamentum prèp d’un ciri encara caud, mas l’intrusion refregís la fisança de l’ostal.',
          choices: [{ label: 'Prendre l’Anèl del Consolamentum e davalar' }],
        },
      },
    },
    dlg_poi_15_cellar: {
      npcName: 'Galariá de Contrabandièr', title: 'Cava Sosterranha — Passatge Secrèt', location: 'Volta Sosterranha',
      nodes: {
        n0: {
          speaker: 'Galariá de Contrabandièr', mood: 'Sosterranh',
          text: 'Jos de bigas de garric, d’escalièrs de calcari davalant prèp de tonas de vin e de tomas vièlhas menan a un tunèl de contrabandièrs passant jos las muralhas e los barrages.',
          choices: [
            { label: 'Empruntar lo tunèl sosterranh cap a la sortida ligada', tag: 'Tunèl Doble' },
            { label: 'Cercar de provisions vièlhas sus las pòsts de cava', tag: 'Provisions' },
            { label: 'Tornar barrar la trapa e demorar aicí' },
          ],
        },
        n_travel: {
          speaker: 'Galariá de Contrabandièr', mood: 'Calme',
          text: 'Lantèrna bassa, vòstra companha traversa la galariá umida sens èsser vista dels gardas de Fornièr e sortís en patz de l’autre costat de las muralhas.',
          choices: [{ label: 'Sortir per la trapa ligada' }],
        },
        n_cheese: {
          speaker: 'Galariá de Contrabandièr', mood: 'Saborós',
          text: 'Prenguètz una toma vièlha d’oelha e una botelha de claret amagada darrièr las tonas.',
          choices: [{ label: 'Embalar las provisions de cava' }],
        },
      },
    },
    dlg_poi_16_sacristy: {
      npcName: 'Registre de Sagristia e Lausa Funerària', title: 'Sagristia & Lausa Funerària', location: 'Sagristia de Capèla',
      nodes: {
        n0: {
          speaker: 'Registre de Sagristia e Lausa Funerària', mood: 'Reverent',
          text: 'De romanin fresc repausa sus la lausa funerària de Mengarda Clèrgue prèp d’un còfre ferrat del registre parroquial. Al canton, una lausa mòbla de trauc de prèire es un pauc desplaçada.',
          choices: [
            { label: 'Corregir vòstres noms dins lo Registre Parroquial (-15% Mefisança)', tag: 'Edicion Registre', clue: 'Registre Parroquial Corregit: Raier vòstra passada de la còpia de Pàmias calma la mefisança del Tribunal.' },
            { label: 'Levar la lausa mòbla prèp de la tomba de Mengarda', tag: 'Lausa Secrèta', clue: 'Amagatal de Mengarda: Jos la lausa repausavan ciris del Consolamentum e una deposicion nomenant Arnaut Sicre coma espion de Fornièr.' },
            { label: 'Mostrar respècte e recular' },
          ],
        },
        n_register: {
          speaker: 'Registre de Sagristia e Lausa Funerària', mood: 'Discrèt',
          text: 'Amb pluma segura e tencha de gala de garric, inscrivètz vòstra companha coma pelegrins ortodòxes cap a Santa Crotz—baissant la mefisança de l’Inquisicion.',
          choices: [{ label: 'Barrar lo còfre ferrat del registre' }],
        },
        n_flagstone: {
          speaker: 'Registre de Sagristia e Lausa Funerària', mood: 'Descobèrt',
          text: 'Jos la lausa desplaçada repausa un pichon paquet de lin amb dos Ciris de Cera, denièrs d’argent e un testimòni amagat abans la venguda de Fornièr.',
          choices: [{ label: 'Tornar pausar la lausa e gardar lo testimòni segur' }],
        },
      },
    },
  },
};
