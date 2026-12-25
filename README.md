# Montaillou: The Seven Hearths

An original medieval dark-fantasy open-world tabletop RPG built with **Three.js**, **TypeScript**, and **Vite** — set across a seamless `192×192` Pyrenean diorama and 2 underground cutaway dungeons.

**Live GitHub Pages Build:** https://c-daneel.github.io/mountaillou/

## Highlights
- **Seamless 192×192 Open World + 2 Cutaway Dungeons**: 10 interconnected Pyrenean regions + *Roman Silver Mines Cavern* & *Montaillou Sunken Crypt* streaming `187` custom-sculpted 3D `.glb` miniatures, buildings, botanical foliage, and geological crags (`1,263` placed world instances).
- **3-Band Resolve Tactical Combat**: Choose 3 of 5 playable classes (**Ser Alaric**, **Mireille of Toulouse**, **Benoit the Crag-Walker**, **Brother Tomas**, **Corinne Ash-Step**). Each hero features a unique Passive, segmented HP-band notches (**I. High Vigor → II. Bloodied → III. Last Stand**), 4 dynamic active skills per band, universal **Shove / Guard / Quick Satchel** actions, 4 tactical throwables, 6 core statuses with elemental combos, persistent ground hazards, and glowing red 1-turn Boss Telegraphs.
- **14 Sculpted Enemies & Multi-Phase Bosses**: Unique AI behaviors for every creature, including 3-phase showdowns against **Master Corvin** (*Watchtower Ridge*) and **The Hollow Shepherd** (*Montaillou Sunken Crypt*).
- **Deep RPG Economy & Progression**: 4-slot equipment (`Weapon`, `Armor`, `Relic`, `Ring`) with comparison deltas and gear passives, **Master Guilhem's 3-Tier Forge Tempering**, **Apothecary Herbal Brewing**, **Gaston's Pyrenean Hearth-Feast**, **7 Hearth-Stone Permanent Party Blessings**, **10 Quests**, **16 Branching Dialogues**, **22 Collectible Lore Books**, **4 Campfire Party Banters**, and a **Dual-Ending Finale**.
- **Responsive Desktop, Tablet & Mobile UI**: 3 live-swappable UI themes (`Obsidian`, `Parchment`, `Minimal`), illustrated 2D Canvas World Map, 3 Chronicle Save Slots with Auto-Save + Export/Import JSON, and **12 original medieval MP3 music tracks** + procedural SFX & ambient soundscapes.

## Running Locally
```bash
npm install
npm run dev
```

## Building for Production
```bash
npm run build
npm run preview
```

## Deployment
Automatic deployment to GitHub Pages is configured via `.github/workflows/deploy-pages.yml` on every push to `main`.
