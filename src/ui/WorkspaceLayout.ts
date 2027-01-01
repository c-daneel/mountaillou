import { gameStore } from '../core/gameState';
import { localizeDom, trText } from '../core/i18n';
import type { HudDockSlot, HudGroupId, WindowDockSlot, WindowLayoutState, WindowPanelId } from '../core/types';

export interface WindowSpec { title: string; defaultDock: WindowDockSlot; w: number; h: number; minW: number; minH: number; }
export const WINDOW_SPECS: Record<WindowPanelId, WindowSpec> = {
  bag: { title: '⚔️ Company Armory & Satchel', defaultDock: 'center', w: 960, h: 660, minW: 360, minH: 340 },
  loot: { title: '📦 Container Loot & Satchel', defaultDock: 'center', w: 980, h: 640, minW: 380, minH: 340 },
  journal: { title: '📜 Parish Journal & Codex', defaultDock: 'center', w: 780, h: 600, minW: 340, minH: 300 },
  map: { title: '🗺️ Pays d’Aillou World Map', defaultDock: 'center', w: 680, h: 620, minW: 320, minH: 320 },
  camp: { title: '🔥 Hearth Camp & Professions', defaultDock: 'center', w: 740, h: 580, minW: 340, minH: 300 },
  shop: { title: '🛒 Merchant Stall & Forge', defaultDock: 'center', w: 780, h: 600, minW: 340, minH: 320 },
  settings: { title: '⚙️ Settings & Chronicles', defaultDock: 'right', w: 420, h: 680, minW: 330, minH: 320 },
};

export const HUD_DOCK_ZONES: readonly HudDockSlot[] = [
  'top-left', 'top-center', 'top-right', 'left-center', 'right-center', 'bottom-left', 'bottom-center', 'bottom-right',
];
export const HUD_GROUP_META: Record<HudGroupId, { icon: string; label: string }> = {
  region: { icon: '📍', label: 'Region Banner' },
  quest: { icon: '📜', label: 'Active Quest' },
  status: { icon: '⏱️', label: 'Status & Tools' },
  party: { icon: '🛡️', label: 'Party Portraits' },
  actions: { icon: '🎒', label: 'Action Menu' },
  notifications: { icon: '🔔', label: 'Notification Popups' },
};
const WIN_DOCK_BUTTONS: Array<[WindowDockSlot, string, string]> = [
  ['top-left', '↖', 'Top-Left'], ['top', '⬆', 'Top Strip'], ['top-right', '↗', 'Top-Right'],
  ['left', '◧', 'Dock Left'], ['center', '▣', 'Center'], ['right', '◨', 'Dock Right'],
  ['bottom-left', '↙', 'Bottom-Left'], ['bottom', '⬇', 'Bottom Strip'], ['bottom-right', '↘', 'Bottom-Right'],
];
const HUD_GRID_SLOTS: Array<[HudDockSlot | null, string, string]> = [
  ['top-left', '↖', 'Top-Left'], ['top-center', '⬆', 'Top-Center'], ['top-right', '↗', 'Top-Right'],
  ['left-center', '⬅', 'Left Edge'], [null, '•', ''], ['right-center', '➡', 'Right Edge'],
  ['bottom-left', '↙', 'Bottom-Left'], ['bottom-center', '⬇', 'Bottom-Center'], ['bottom-right', '↘', 'Bottom-Right'],
];
const RESIZE_DIRS = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export interface RectPx { left: number; top: number; w: number; h: number; }

export function computeWindowRect(id: WindowPanelId, saved: WindowLayoutState | undefined, vw: number, vh: number, cascadeIdx = 0): RectPx {
  const spec = WINDOW_SPECS[id], M = 10, TOP = 60, BOT = 62;
  const usableW = Math.max(260, vw - M * 2), usableH = Math.max(200, vh - TOP - BOT);
  if (vw <= 720) {
    const h = saved?.collapsed ? 38 : Math.min(usableH, Math.max(spec.minH, Math.round(vh * 0.72)));
    return { left: 8, top: Math.max(46, vh - h - 56), w: Math.max(260, vw - 16), h };
  }
  const dock = saved?.dock ?? spec.defaultDock;
  const reqW = saved?.w ?? spec.w, reqH = saved?.h ?? spec.h;
  const minW = Math.min(spec.minW, usableW), minH = Math.min(spec.minH, usableH);
  const sideW = clamp(saved?.w ?? Math.min(430, Math.round(usableW * 0.36)), minW, Math.round(usableW * 0.74));
  const barH = clamp(saved?.h ?? Math.min(320, Math.round(usableH * 0.44)), minH, Math.round(usableH * 0.74));
  const halfW = clamp(saved?.w ?? Math.round((usableW - 10) * 0.48), minW, Math.round(usableW * 0.72));
  const halfH = clamp(saved?.h ?? Math.round((usableH - 10) * 0.48), minH, Math.round(usableH * 0.72));
  let rect: RectPx;
  if (dock === 'left') rect = { left: M, top: TOP, w: sideW, h: usableH };
  else if (dock === 'right') rect = { left: vw - M - sideW, top: TOP, w: sideW, h: usableH };
  else if (dock === 'top') rect = { left: M, top: TOP, w: usableW, h: barH };
  else if (dock === 'bottom') rect = { left: M, top: TOP + usableH - barH, w: usableW, h: barH };
  else if (dock === 'top-left' || dock === 'left-top') rect = { left: M, top: TOP, w: halfW, h: halfH };
  else if (dock === 'top-right' || dock === 'right-top') rect = { left: vw - M - halfW, top: TOP, w: halfW, h: halfH };
  else if (dock === 'bottom-left' || dock === 'left-bottom') rect = { left: M, top: TOP + usableH - halfH, w: halfW, h: halfH };
  else if (dock === 'bottom-right' || dock === 'right-bottom') rect = { left: vw - M - halfW, top: TOP + usableH - halfH, w: halfW, h: halfH };
  else if (dock === 'float') {
    const w = clamp(reqW, minW, usableW), h = clamp(reqH, minH, vh - M * 2);
    rect = { left: clamp(Math.round((saved?.x ?? 0.14) * vw), M, Math.max(M, vw - w - M)), top: clamp(Math.round((saved?.y ?? 0.12) * vh), M, Math.max(M, vh - 46)), w, h };
  } else {
    const w = clamp(reqW, minW, usableW), h = clamp(reqH, minH, usableH), off = (cascadeIdx % 4) * 26;
    rect = { left: clamp(Math.round((vw - w) * 0.5) + off, M, Math.max(M, vw - w - M)), top: clamp(Math.round(TOP + (usableH - h) * 0.5) + off, TOP, Math.max(TOP, vh - h - BOT)), w, h };
  }
  if (saved?.collapsed) rect.h = 38;
  return rect;
}

function detectWindowSnapZone(cx: number, cy: number, vw: number, vh: number): WindowDockSlot | null {
  const ex = Math.min(72, vw * 0.08), ey = Math.min(68, vh * 0.09);
  const L = cx < ex, R = cx > vw - ex, T = cy < ey + 34, B = cy > vh - ey - 28;
  if (L && T) return 'top-left';
  if (R && T) return 'top-right';
  if (L && B) return 'bottom-left';
  if (R && B) return 'bottom-right';
  if (L) return 'left';
  if (R) return 'right';
  if (T) return Math.abs(cx - vw * 0.5) < 90 ? 'center' : 'top';
  if (B) return 'bottom';
  return null;
}

interface ManagedWindow { id: WindowPanelId; shell: HTMLDivElement; content: HTMLDivElement; titleEl: HTMLSpanElement; dockBadgeEl: HTMLSpanElement; pinBtn: HTMLButtonElement; collapseBtn: HTMLButtonElement; closeBtn: HTMLButtonElement; }

export class WorkspaceLayoutManager {
  private readonly winLayer: HTMLDivElement;
  private readonly snapPreview: HTMLDivElement;
  private readonly hudDropLayer: HTMLDivElement;
  private readonly popoverEl: HTMLDivElement;
  private windows = new Map<WindowPanelId, ManagedWindow>();
  private activeWindowDrag: WindowPanelId | null = null;
  private activeHudDrag: HudGroupId | null = null;
  private openPopoverKey: string | null = null;

  constructor(private readonly root: HTMLElement) {
    this.winLayer = document.createElement('div'); this.winLayer.className = 'wm-layer';
    this.snapPreview = document.createElement('div'); this.snapPreview.className = 'wm-snap-preview'; this.snapPreview.style.display = 'none';
    this.hudDropLayer = document.createElement('div'); this.hudDropLayer.className = 'hud-drop-overlay'; this.hudDropLayer.style.display = 'none';
    this.popoverEl = document.createElement('div'); this.popoverEl.className = 'panel wm-dock-popover ui-interactive'; this.popoverEl.style.display = 'none';
    this.hudDropLayer.innerHTML = HUD_DOCK_ZONES.map((z) => `<div class="hud-drop-target" data-hud-drop-zone="${z}"><span>${z.replace('-', ' ')}</span></div>`).join('');
    root.append(this.winLayer, this.snapPreview, this.hudDropLayer, this.popoverEl);
    window.addEventListener('resize', () => this.repositionAllWindows());
    window.addEventListener('pointerdown', (e) => {
      if (this.openPopoverKey && !this.popoverEl.contains(e.target as Node) && !(e.target as HTMLElement | null)?.closest?.('[data-wm-dock-menu],[data-hud-grip]')) this.closePopover();
    }, true);
  }

  public isDraggingHud(): boolean { return this.activeHudDrag !== null; }
  public isInteractingWindow(id: WindowPanelId): boolean { return this.activeWindowDrag === id; }
  public closePopover(): void { this.openPopoverKey = null; this.popoverEl.style.display = 'none'; this.popoverEl.innerHTML = ''; }

  public getOrCreateWindow(id: WindowPanelId): HTMLDivElement {
    const ex = this.windows.get(id);
    if (ex) return ex.content;
    const spec = WINDOW_SPECS[id], shell = document.createElement('div');
    shell.className = 'panel wm-window ui-interactive'; shell.dataset.winId = id;
    const resizers = RESIZE_DIRS.map((d) => `<div class="wm-resizer" data-resize="${d}"></div>`).join('');
    shell.innerHTML = `<div class="wm-titlebar"><div class="wm-title-left"><span class="wm-grip" aria-hidden="true">⋮⋮</span><span class="font-display wm-title">${spec.title}</span><span class="wm-dock-badge"></span></div>
      <div class="wm-title-actions"><button type="button" class="wm-btn" data-wm-pin="1" title="Pin window (stays open during fast travel)">📌</button><button type="button" class="wm-btn" data-wm-dock-menu="1" title="Dock or Float Window">⊞</button><button type="button" class="wm-btn" data-wm-collapse="1" title="Collapse / Expand Window">▾</button><button type="button" class="wm-btn wm-close-btn" data-wm-close="1" title="Close Window">✕</button></div></div>
      <div class="wm-content"></div>${resizers}`;
    const mw: ManagedWindow = {
      id, shell, content: shell.querySelector<HTMLDivElement>('.wm-content')!,
      titleEl: shell.querySelector<HTMLSpanElement>('.wm-title')!, dockBadgeEl: shell.querySelector<HTMLSpanElement>('.wm-dock-badge')!,
      pinBtn: shell.querySelector<HTMLButtonElement>('[data-wm-pin]')!, collapseBtn: shell.querySelector<HTMLButtonElement>('[data-wm-collapse]')!,
      closeBtn: shell.querySelector<HTMLButtonElement>('[data-wm-close]')!,
    };
    shell.addEventListener('pointerdown', () => gameStore.focusWindow(id));
    mw.pinBtn.addEventListener('click', (e) => {
      e.stopPropagation(); const cur = gameStore.state.settings.uiLayout.windows[id];
      gameStore.updateWindowLayout(id, { pinned: !cur?.pinned });
    });
    mw.collapseBtn.addEventListener('click', (e) => {
      e.stopPropagation(); const cur = gameStore.state.settings.uiLayout.windows[id];
      gameStore.updateWindowLayout(id, { collapsed: !cur?.collapsed });
    });
    mw.closeBtn.addEventListener('click', (e) => { e.stopPropagation(); this.closePopover(); gameStore.closeWindow(id); });
    shell.querySelector<HTMLButtonElement>('[data-wm-dock-menu]')?.addEventListener('click', (e) => {
      e.stopPropagation(); this.toggleWindowDockPopover(id, e.currentTarget as HTMLElement);
    });
    const titlebar = shell.querySelector<HTMLElement>('.wm-titlebar')!;
    titlebar.addEventListener('dblclick', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      const cur = gameStore.state.settings.uiLayout.windows[id];
      gameStore.updateWindowLayout(id, { collapsed: !cur?.collapsed });
    });
    titlebar.addEventListener('pointerdown', (e) => this.startWindowDrag(id, shell, e));
    shell.querySelectorAll<HTMLElement>('[data-resize]').forEach((h) => h.addEventListener('pointerdown', (e) => this.startWindowResize(id, shell, h.dataset.resize!, e)));
    this.winLayer.appendChild(shell); this.windows.set(id, mw);
    return mw.content;
  }

  public syncWindows(openIds: WindowPanelId[], hasBlockingModal: boolean): void {
    const openSet = new Set(openIds);
    for (const [id, mw] of this.windows) {
      if (!openSet.has(id)) { mw.shell.remove(); this.windows.delete(id); }
    }
    const vw = window.innerWidth, vh = window.innerHeight;
    let centerCascade = 0;
    openIds.forEach((id, idx) => {
      const mw = this.windows.get(id); if (!mw) return;
      const saved = gameStore.state.settings.uiLayout.windows[id], dock = saved?.dock ?? WINDOW_SPECS[id].defaultDock;
      const isTop = idx === openIds.length - 1;
      mw.shell.style.zIndex = String(40 + idx);
      mw.shell.dataset.wmDock = dock;
      mw.shell.classList.toggle('wm-focused', isTop);
      mw.shell.classList.toggle('wm-collapsed', Boolean(saved?.collapsed));
      mw.pinBtn.classList.toggle('is-active', Boolean(saved?.pinned));
      mw.collapseBtn.textContent = saved?.collapsed ? '▸' : '▾';
      mw.dockBadgeEl.textContent = dock === 'center' ? '' : dock === 'float' ? trText('Float') : trText(dock.replace('-', ' '));
      mw.titleEl.textContent = trText(WINDOW_SPECS[id].title);
      localizeDom(mw.shell.querySelector('.wm-title-actions'));
      if (isTop && !hasBlockingModal) mw.closeBtn.id = 'modal-close-btn';
      else if (mw.closeBtn.id === 'modal-close-btn') mw.closeBtn.removeAttribute('id');
      if (this.activeWindowDrag !== id) {
        const r = computeWindowRect(id, saved, vw, vh, dock === 'center' ? centerCascade++ : 0);
        Object.assign(mw.shell.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.w}px`, height: `${r.h}px` });
      }
    });
  }

  public repositionAllWindows(): void {
    this.syncWindows(gameStore.state.openWindows, gameStore.isWorldInputBlocked() || gameStore.state.activeModal === 'well');
  }

  private startWindowDrag(id: WindowPanelId, shell: HTMLDivElement, ev: PointerEvent): void {
    if (ev.button !== 0 || (ev.target as HTMLElement).closest('button') || window.innerWidth <= 720) return;
    ev.preventDefault(); this.closePopover(); gameStore.focusWindow(id);
    const startX = ev.clientX, startY = ev.clientY, r0 = shell.getBoundingClientRect();
    let moved = false, snapZone: WindowDockSlot | null = null;
    const onMove = (me: PointerEvent) => {
      const dx = me.clientX - startX, dy = me.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      if (!moved) { moved = true; this.activeWindowDrag = id; shell.classList.add('wm-dragging'); }
      const vw = window.innerWidth, vh = window.innerHeight;
      const nx = clamp(r0.left + dx, 6, Math.max(6, vw - r0.width - 6)), ny = clamp(r0.top + dy, 6, Math.max(6, vh - 42));
      shell.style.left = `${Math.round(nx)}px`; shell.style.top = `${Math.round(ny)}px`;
      snapZone = detectWindowSnapZone(me.clientX, me.clientY, vw, vh);
      if (snapZone) {
        const sr = computeWindowRect(id, { ...(gameStore.state.settings.uiLayout.windows[id] ?? { dock: 'float', x: 0.1, y: 0.1, w: r0.width, h: r0.height }), dock: snapZone, collapsed: false }, vw, vh, 0);
        Object.assign(this.snapPreview.style, { display: 'block', left: `${sr.left}px`, top: `${sr.top}px`, width: `${sr.w}px`, height: `${sr.h}px` });
        this.snapPreview.dataset.snapLabel = trText(`Dock: ${snapZone.replace('-', ' ')}`);
      } else this.snapPreview.style.display = 'none';
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp);
      this.snapPreview.style.display = 'none'; shell.classList.remove('wm-dragging'); this.activeWindowDrag = null;
      if (!moved) return;
      const vw = window.innerWidth, vh = window.innerHeight, cur = gameStore.state.settings.uiLayout.windows[id], r = shell.getBoundingClientRect();
      if (snapZone) gameStore.updateWindowLayout(id, { dock: snapZone, w: Math.round(cur?.w ?? r.width), h: Math.round(cur?.h ?? r.height) });
      else gameStore.updateWindowLayout(id, { dock: 'float', x: r.left / Math.max(1, vw), y: r.top / Math.max(1, vh), w: Math.round(r.width), h: Math.round(cur?.collapsed ? (cur.h || WINDOW_SPECS[id].h) : r.height) });
    };
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp);
  }

  private startWindowResize(id: WindowPanelId, shell: HTMLDivElement, dir: string, ev: PointerEvent): void {
    if (ev.button !== 0 || window.innerWidth <= 720) return;
    ev.preventDefault(); ev.stopPropagation(); this.closePopover(); gameStore.focusWindow(id);
    const spec = WINDOW_SPECS[id], r0 = shell.getBoundingClientRect(), sx = ev.clientX, sy = ev.clientY;
    this.activeWindowDrag = id; shell.classList.add('wm-dragging');
    let curL = r0.left, curT = r0.top, curW = r0.width, curH = r0.height;
    const onMove = (me: PointerEvent) => {
      const dx = me.clientX - sx, dy = me.clientY - sy, vw = window.innerWidth, vh = window.innerHeight;
      let l = r0.left, t = r0.top, w = r0.width, h = r0.height;
      if (dir.includes('e')) w = clamp(r0.width + dx, spec.minW, vw - r0.left - 8);
      if (dir.includes('s')) h = clamp(r0.height + dy, spec.minH, vh - r0.top - 8);
      if (dir.includes('w')) { const nw = clamp(r0.width - dx, spec.minW, r0.right - 8); l = r0.right - nw; w = nw; }
      if (dir.includes('n')) { const nh = clamp(r0.height - dy, spec.minH, r0.bottom - 8); t = r0.bottom - nh; h = nh; }
      curL = l; curT = t; curW = w; curH = h;
      Object.assign(shell.style, { left: `${Math.round(l)}px`, top: `${Math.round(t)}px`, width: `${Math.round(w)}px`, height: `${Math.round(h)}px` });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp);
      shell.classList.remove('wm-dragging'); this.activeWindowDrag = null;
      const vw = window.innerWidth, vh = window.innerHeight, prevDock = gameStore.state.settings.uiLayout.windows[id]?.dock ?? spec.defaultDock;
      const keepDock = (prevDock === 'left' && dir === 'e') || (prevDock === 'right' && dir === 'w') || (prevDock === 'top' && dir === 's') || (prevDock === 'bottom' && dir === 'n')
        || ((prevDock === 'top-left' || prevDock === 'top-right' || prevDock === 'bottom-left' || prevDock === 'bottom-right') && !dir.includes('n') && prevDock.startsWith('top'))
        || ((prevDock === 'bottom-left' || prevDock === 'bottom-right') && !dir.includes('s'));
      gameStore.updateWindowLayout(id, { dock: keepDock ? prevDock : 'float', collapsed: false, x: curL / Math.max(1, vw), y: curT / Math.max(1, vh), w: Math.round(curW), h: Math.round(curH) });
    };
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp);
  }

  private toggleWindowDockPopover(id: WindowPanelId, anchor: HTMLElement): void {
    const key = `win:${id}`;
    if (this.openPopoverKey === key) { this.closePopover(); return; }
    this.openPopoverKey = key;
    const curDock = gameStore.state.settings.uiLayout.windows[id]?.dock ?? WINDOW_SPECS[id].defaultDock;
    this.popoverEl.innerHTML = `<div class="wm-pop-title">Dock Window</div><div class="wm-dock-grid">${WIN_DOCK_BUTTONS.map(([slot, ic, lbl]) =>
      `<button type="button" class="btn btn-sm ${curDock === slot ? 'btn-primary' : ''}" data-pick-win-dock="${slot}" title="${lbl}">${ic}</button>`).join('')}</div>
      <div class="wm-pop-footer"><button type="button" class="btn btn-sm ${curDock === 'float' ? 'btn-primary' : ''}" data-pick-win-dock="float">🪟 Float</button><button type="button" class="btn btn-sm" data-pick-win-reset="1">↺ Default</button></div>`;
    this.popoverEl.querySelectorAll<HTMLElement>('[data-pick-win-dock]').forEach((b) => b.addEventListener('click', () => {
      const slot = b.dataset.pickWinDock as WindowDockSlot;
      const spec = WINDOW_SPECS[id];
      gameStore.updateWindowLayout(id, { dock: slot, collapsed: false, ...(slot === 'float' ? { x: 0.16, y: 0.14, w: spec.w, h: spec.h } : {}) });
      this.closePopover();
    }));
    this.popoverEl.querySelector('[data-pick-win-reset]')?.addEventListener('click', () => {
      const spec = WINDOW_SPECS[id];
      gameStore.updateWindowLayout(id, { dock: spec.defaultDock, x: 0.12, y: 0.12, w: spec.w, h: spec.h, pinned: false, collapsed: false });
      this.closePopover();
    });
    this.positionPopoverNear(anchor);
  }

  public toggleHudDockPopover(groupId: HudGroupId, anchor: HTMLElement): void {
    const key = `hud:${groupId}`;
    if (this.openPopoverKey === key) { this.closePopover(); return; }
    this.openPopoverKey = key;
    const meta = HUD_GROUP_META[groupId], cur = gameStore.state.settings.uiLayout.hud[groupId]?.zone ?? 'top-left';
    this.popoverEl.innerHTML = `<div class="wm-pop-title">${meta.icon} Dock ${meta.label}</div><div class="wm-dock-grid">${HUD_GRID_SLOTS.map(([slot, ic, lbl]) =>
      slot ? `<button type="button" class="btn btn-sm ${cur === slot ? 'btn-primary' : ''}" data-pick-hud-dock="${slot}" title="${lbl}">${ic}</button>` : '<span class="wm-dock-spacer">•</span>').join('')}</div>
      <div class="wm-pop-footer"><button type="button" class="btn btn-sm" data-hud-pop-edit="1">${gameStore.state.hudEditMode ? '✓ Finish Edit' : '📐 Edit All HUD'}</button><button type="button" class="btn btn-sm" data-hud-pop-reset="1">↺ Reset</button></div>`;
    this.popoverEl.querySelectorAll<HTMLElement>('[data-pick-hud-dock]').forEach((b) => b.addEventListener('click', () => {
      gameStore.dockHudGroup(groupId, { zone: b.dataset.pickHudDock as HudDockSlot }); this.closePopover();
    }));
    this.popoverEl.querySelector('[data-hud-pop-edit]')?.addEventListener('click', () => { gameStore.setHudEditMode(!gameStore.state.hudEditMode); this.closePopover(); });
    this.popoverEl.querySelector('[data-hud-pop-reset]')?.addEventListener('click', () => { gameStore.resetUiWorkspaceLayout(); this.closePopover(); });
    this.positionPopoverNear(anchor);
  }

  private positionPopoverNear(anchor: HTMLElement): void {
    localizeDom(this.popoverEl);
    this.popoverEl.style.display = 'flex';
    const r = anchor.getBoundingClientRect(), pw = this.popoverEl.offsetWidth || 184, ph = this.popoverEl.offsetHeight || 168;
    const left = clamp(r.right - pw, 8, Math.max(8, window.innerWidth - pw - 8));
    const top = r.bottom + ph + 8 < window.innerHeight ? r.bottom + 6 : Math.max(8, r.top - ph - 6);
    this.popoverEl.style.left = `${Math.round(left)}px`; this.popoverEl.style.top = `${Math.round(top)}px`;
  }

  public bindHudWidgetDrag(widgetEl: HTMLElement, groupId: HudGroupId): void {
    const grip = widgetEl.querySelector<HTMLElement>('[data-hud-grip]');
    if (!grip) return;
    let suppressGripClick = false;
    grip.addEventListener('click', (e) => {
      e.stopPropagation();
      if (suppressGripClick) { suppressGripClick = false; return; }
      this.toggleHudDockPopover(groupId, grip);
    });
    const startDrag = (ev: PointerEvent) => {
      if (ev.button !== 0 || window.innerWidth <= 720) return;
      const fromGrip = Boolean((ev.target as HTMLElement).closest('[data-hud-grip]'));
      if (!fromGrip && (!gameStore.state.hudEditMode || (ev.target as HTMLElement).closest('button,input,select'))) return;
      ev.preventDefault(); ev.stopPropagation(); this.closePopover();
      const sx = ev.clientX, sy = ev.clientY, r0 = widgetEl.getBoundingClientRect();
      let dragging = false, ghost: HTMLDivElement | null = null, hoveredZone: HudDockSlot | null = null;
      const onMove = (me: PointerEvent) => {
        if (!dragging && Math.hypot(me.clientX - sx, me.clientY - sy) < 5) return;
        if (!dragging) {
          dragging = true; suppressGripClick = true; this.activeHudDrag = groupId;
          localizeDom(this.hudDropLayer); this.hudDropLayer.style.display = 'grid';
          ghost = document.createElement('div'); ghost.className = 'panel hud-drag-ghost';
          ghost.textContent = trText(`${HUD_GROUP_META[groupId].icon} ${HUD_GROUP_META[groupId].label}`);
          document.body.appendChild(ghost); widgetEl.classList.add('hud-widget-dragging');
        }
        if (ghost) { ghost.style.left = `${me.clientX}px`; ghost.style.top = `${me.clientY}px`; }
        let hit: HudDockSlot | null = null;
        this.hudDropLayer.querySelectorAll<HTMLElement>('[data-hud-drop-zone]').forEach((el) => {
          const br = el.getBoundingClientRect();
          const inside = me.clientX >= br.left && me.clientX <= br.right && me.clientY >= br.top && me.clientY <= br.bottom;
          el.classList.toggle('is-drop-hover', inside);
          if (inside) hit = el.dataset.hudDropZone as HudDockSlot;
        });
        hoveredZone = hit;
      };
      const onUp = (ue: PointerEvent) => {
        window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp);
        this.hudDropLayer.style.display = 'none'; ghost?.remove(); widgetEl.classList.remove('hud-widget-dragging');
        this.activeHudDrag = null;
        if (!dragging) return;
        if (hoveredZone) gameStore.dockHudGroup(groupId, { zone: hoveredZone });
        else {
          const xPct = clamp((ue.clientX - r0.width * 0.5) / Math.max(1, window.innerWidth), 0.01, 0.90);
          const yPct = clamp((ue.clientY - r0.height * 0.5) / Math.max(1, window.innerHeight), 0.01, 0.90);
          gameStore.dockHudGroup(groupId, { zone: 'free', xPct, yPct });
        }
      };
      window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp);
    };
    grip.addEventListener('pointerdown', startDrag);
    widgetEl.addEventListener('pointerdown', startDrag);
  }

  public applyNotificationPlacement(stackEl: HTMLDivElement, mode: string, activeModal: string): void {
    const place = gameStore.state.settings.uiLayout.hud.notifications ?? { zone: 'bottom-center' as HudDockSlot };
    const isDefaultBottom = place.zone === 'bottom-center';
    const liftCls = isDefaultBottom ? (mode === 'combat' ? ' above-combat' : (mode === 'dialogue' || activeModal === 'well') ? ' above-dialogue' : '') : '';
    stackEl.className = `center-notif-stack${liftCls}${gameStore.state.hudEditMode ? ' hud-edit-active' : ''}`;
    stackEl.dataset.hudZone = place.zone;
    if (place.zone === 'free') {
      stackEl.style.left = `${Math.round((place.xPct ?? 0.5) * 1000) / 10}%`;
      stackEl.style.top = `${Math.round((place.yPct ?? 0.8) * 1000) / 10}%`;
      stackEl.style.right = 'auto'; stackEl.style.bottom = 'auto'; stackEl.style.transform = 'none';
    } else {
      stackEl.style.left = ''; stackEl.style.top = ''; stackEl.style.right = ''; stackEl.style.bottom = ''; stackEl.style.transform = '';
    }
    const existingAnchor = stackEl.querySelector<HTMLDivElement>('#hud-notif-anchor');
    if (gameStore.state.hudEditMode && mode === 'exploration') {
      if (!existingAnchor) {
        const card = document.createElement('div');
        card.id = 'hud-notif-anchor'; card.className = 'panel hud-widget hud-notif-anchor ui-interactive'; card.dataset.hudGroup = 'notifications';
        card.innerHTML = `<button type="button" class="hud-drag-grip" data-hud-grip="notifications" title="Drag or click to dock Notification Popups">⋮⋮</button><span style="font-size:12px;font-weight:700;color:var(--accent)">🔔 Notification Popups</span><span class="badge">${place.zone}</span>`;
        this.bindHudWidgetDrag(card, 'notifications');
        stackEl.prepend(card);
        localizeDom(card);
      } else {
        const b = existingAnchor.querySelector('.badge'); if (b) b.textContent = trText(place.zone);
        localizeDom(existingAnchor);
      }
    } else if (existingAnchor) existingAnchor.remove();
  }
}
