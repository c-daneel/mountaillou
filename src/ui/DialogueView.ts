import { gameStore } from '../core/gameState';
import { localizeDom, trDialogueView } from '../core/i18n';
import { dialogueSystem } from '../systems/DialogueSystem';
export class DialogueView {
  public render(container: HTMLElement): void {
    const cur = dialogueSystem.getCurrent();
    if (!cur) { container.innerHTML = ''; return; }
    const { tree, node } = cur, nodeId = gameStore.state.activeDialogueNodeId || tree.startNode;
    const shopId = dialogueSystem.getShopForDialogue(tree.id), loc = trDialogueView(tree, nodeId, node);
    const choicesHtml = node.choices.length > 0
      ? node.choices.map((ch, idx) => {
          const matched = dialogueSystem.isChoiceTagMatched(ch), disabled = dialogueSystem.isChoiceDisabled(ch), lch = loc.choices[idx];
          const cleanLabel = (lch?.label ?? ch.label).replace(/^\[[^\]]+\]\s*/, ''), tagTxt = lch?.tag ?? ch.tag;
          const badge = tagTxt ? `<span class="badge" style="margin-right:6px${matched ? '' : ';opacity:0.65'}">${matched ? '★ ' : ''}${tagTxt}</span>` : '';
          return `<button class="dialogue-choice ${matched ? 'tag-matched' : ''}" data-choice-idx="${idx}" data-no-i18n="1" ${disabled ? 'disabled style="opacity:0.48;cursor:not-allowed"' : ''}>${badge}${cleanLabel}</button>`;
        }).join('')
      : '<button class="btn btn-primary" id="dlg-finish-btn">End Conversation</button>';
    container.innerHTML = `<div class="dialogue-backdrop"><div class="panel dialogue-card">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px">
        <div data-no-i18n="1"><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><strong class="font-display" style="font-size:17px;color:var(--accent)">${loc.speaker}</strong>${loc.mood ? `<span class="badge">${loc.mood}</span>` : ''}</div>
          <div style="font-size:11.5px;color:var(--text-muted);margin-top:2px">${loc.treeTitle} • ${loc.treeLocation}</div></div>
        <div style="display:flex;gap:6px;flex-shrink:0">${shopId ? '<button class="btn btn-sm btn-primary" id="dlg-shop-btn">🛒 Trade</button>' : ''}<button class="btn btn-sm" id="dlg-close-btn">✕ Leave</button></div>
      </div>
      <div class="font-story" data-no-i18n="1" style="font-size:17px;line-height:1.55;color:var(--text-primary);white-space:pre-line">${loc.text}</div>
      ${loc.clue ? `<div class="card highlight" style="font-size:12.5px">🔍 <strong>Clue Logged:</strong> <span data-no-i18n="1">${loc.clue}</span></div>` : ''}
      <div style="display:flex;flex-direction:column;gap:7px;margin-top:4px">${choicesHtml}</div>
    </div></div>`;
    localizeDom(container);
    container.querySelector('#dlg-shop-btn')?.addEventListener('click', () => { if (!shopId) return; dialogueSystem.closeDialogue(); gameStore.openShop(shopId); });
    const close = () => dialogueSystem.closeDialogue();
    container.querySelector('#dlg-close-btn')?.addEventListener('click', close);
    container.querySelector('#dlg-finish-btn')?.addEventListener('click', close);
    container.querySelectorAll<HTMLElement>('[data-choice-idx]').forEach((el) => el.addEventListener('click', () => dialogueSystem.selectChoice(Number(el.dataset.choiceIdx))));
  }
}