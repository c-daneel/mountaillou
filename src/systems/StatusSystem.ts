import type { ActiveStatus, CombatUnit, StatusEffectId } from '../core/types';

export interface StatusMeta {
  id: StatusEffectId;
  icon: string;
  label: string;
  color: string;
  hexColor: number;
  description: string;
  negative: boolean;
}

export const STATUS_META: Record<StatusEffectId, StatusMeta> = {
  burning: {
    id: 'burning',
    icon: '🔥',
    label: 'Burning',
    color: '#f97316',
    hexColor: 0xf97316,
    description: 'Takes 4 Fire damage at start of turn. Detonatable by Leyline Nova (+5 dmg)!',
    negative: true,
  },
  chilled: {
    id: 'chilled',
    icon: '❄️',
    label: 'Chilled',
    color: '#38bdf8',
    hexColor: 0x38bdf8,
    description: '-2 Move and -2 Defense. Shattered by Knight Steel Cleave (+4 bonus dmg)!',
    negative: true,
  },
  bleeding: {
    id: 'bleeding',
    icon: '🩸',
    label: 'Bleeding',
    color: '#ef4444',
    hexColor: 0xef4444,
    description: 'Takes 3 damage whenever moving or acting. Rogue attacks crit Bleeding targets!',
    negative: true,
  },
  staggered: {
    id: 'staggered',
    icon: '⚡',
    label: 'Staggered',
    color: '#facc15',
    hexColor: 0xfacc15,
    description: 'Loses turn action and interrupts Boss Telegraphs & Gargoyle stone regeneration!',
    negative: true,
  },
  guarded: {
    id: 'guarded',
    icon: '🛡️',
    label: 'Guarded',
    color: '#60a5fa',
    hexColor: 0x60a5fa,
    description: 'Reduces next incoming hit by 50% and adds +3 Defense.',
    negative: false,
  },
  hexed: {
    id: 'hexed',
    icon: '🌑',
    label: 'Hexed',
    color: '#c084fc',
    hexColor: 0xc084fc,
    description: '-25% damage dealt and +3 Radiant/Fire damage taken. Cleansed by Cleric heals.',
    negative: true,
  },
  rooted: {
    id: 'rooted',
    icon: '🕸️',
    label: 'Rooted',
    color: '#a3e635',
    hexColor: 0xa3e635,
    description: 'Pinned in place and unable to move.',
    negative: true,
  },
};

export class StatusSystem {
  public apply(
    unit: CombatUnit,
    id: StatusEffectId,
    turns = 2,
    potency = 3,
    immuneTo: StatusEffectId[] = []
  ): boolean {
    if (immuneTo.includes(id)) return false;
    const existing = unit.statuses.find((s) => s.id === id);
    if (existing) {
      existing.turns = Math.max(existing.turns, turns);
      existing.potency = Math.max(existing.potency, potency);
    } else {
      unit.statuses.push({ id, turns, potency });
    }
    return true;
  }

  public has(unit: CombatUnit, id: StatusEffectId): boolean {
    return unit.statuses.some((s) => s.id === id && s.turns > 0);
  }

  public remove(unit: CombatUnit, id: StatusEffectId): boolean {
    const before = unit.statuses.length;
    unit.statuses = unit.statuses.filter((s) => s.id !== id);
    return unit.statuses.length < before;
  }

  public cleanseNegative(unit: CombatUnit, only?: StatusEffectId[]): number {
    const before = unit.statuses.length;
    unit.statuses = unit.statuses.filter((s) => {
      if (only) return !only.includes(s.id);
      return !STATUS_META[s.id]?.negative;
    });
    return before - unit.statuses.length;
  }

  public getMovePenalty(unit: CombatUnit, ignoreSlow = false): number {
    if (ignoreSlow) return 0;
    return this.has(unit, 'chilled') ? -2 : 0;
  }

  public getDefenseDelta(unit: CombatUnit): number {
    let delta = 0;
    if (this.has(unit, 'chilled')) delta -= 2;
    if (this.has(unit, 'guarded')) delta += 3;
    return delta;
  }

  public getOutgoingDamageMultiplier(unit: CombatUnit): number {
    return this.has(unit, 'hexed') ? 0.75 : 1.0;
  }

  /**
   * Computes incoming damage after Guarded (50% reduction, consumed on hit) & Hexed (+3 fire/radiant).
   */
  public filterIncomingDamage(
    victim: CombatUnit,
    rawDamage: number,
    isFireOrRadiant = false
  ): { finalDamage: number; guardedProc: boolean } {
    let dmg = rawDamage;
    if (isFireOrRadiant && this.has(victim, 'hexed')) {
      dmg += 3;
    }
    let guardedProc = false;
    if (this.has(victim, 'guarded')) {
      dmg = Math.max(1, Math.round(dmg * 0.5));
      this.remove(victim, 'guarded');
      guardedProc = true;
    }
    return { finalDamage: Math.max(1, dmg), guardedProc };
  }

  /**
   * Trigger Bleeding damage (3 dmg) when a Bleeding unit moves or acts.
   */
  public triggerBleedOnAction(unit: CombatUnit): number {
    const bleed = unit.statuses.find((s) => s.id === 'bleeding' && s.turns > 0);
    if (!bleed || unit.hp <= 0) return 0;
    const dmg = Math.max(2, bleed.potency || 3);
    unit.hp = Math.max(0, unit.hp - dmg);
    return dmg;
  }

  /**
   * End/start-of-turn tick: applies Burning DoT and decrements durations.
   */
  public tickTurnStatuses(unit: CombatUnit): Array<{ id: StatusEffectId; damage: number }> {
    const events: Array<{ id: StatusEffectId; damage: number }> = [];
    for (const s of unit.statuses) {
      if (s.id === 'burning' && unit.hp > 0) {
        const dmg = Math.max(3, s.potency || 4);
        unit.hp = Math.max(0, unit.hp - dmg);
        events.push({ id: 'burning', damage: dmg });
      }
      s.turns -= 1;
    }
    unit.statuses = unit.statuses.filter((s) => s.turns > 0);
    return events;
  }

  public renderBadgesHtml(statuses: ActiveStatus[]): string {
    if (!statuses || statuses.length === 0) return '';
    return statuses
      .map((s) => {
        const meta = STATUS_META[s.id];
        if (!meta) return '';
        return `<span title="${meta.label} (${s.turns}t): ${meta.description}" style="color:${meta.color}">${meta.icon}${s.turns}</span>`;
      })
      .join(' ');
  }
}

export const statusSystem = new StatusSystem();
