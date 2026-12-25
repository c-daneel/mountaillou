import { gameStore } from '../core/gameState';
import { audioSystem } from '../systems/AudioSystem';
import { dialogueSystem } from '../systems/DialogueSystem';

export class DialogueView {
  public render(container: HTMLElement): void {
    const cur = dialogueSystem.getCurrent();
    if (!cur) {
      container.innerHTML = '';
      return;
    }

    const { tree, node } = cur;
    const shopId = dialogueSystem.getShopForDialogue(tree.id);

    container.innerHTML = `
      <div class="dialogue-backdrop">
        <div class="panel dialogue-card">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px">
            <div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <strong class="font-display" style="font-size:17px;color:var(--accent)">${node.speaker}</strong>
                ${node.mood ? `<span class="badge">${node.mood}</span>` : ''}
              </div>
              <div style="font-size:11.5px;color:var(--text-muted);margin-top:2px">
                ${tree.title} • ${tree.location}
              </div>
            </div>
            <div style="display:flex;gap:6px;flex-shrink:0">
              ${shopId ? `<button class="btn btn-sm btn-primary" id="dlg-shop-btn">🛒 Trade</button>` : ''}
              <button class="btn btn-sm" id="dlg-close-btn">✕ Leave</button>
            </div>
          </div>

          <div class="font-story" style="font-size:17px;line-height:1.55;color:var(--text-primary);white-space:pre-line">
            ${node.text}
          </div>

          ${
            node.clue
              ? `<div class="card highlight" style="font-size:12.5px">🔍 <strong>Clue Logged:</strong> ${node.clue}</div>`
              : ''
          }

          <div style="display:flex;flex-direction:column;gap:7px;margin-top:4px">
            ${
              node.choices.length > 0
                ? node.choices
                    .map((ch, idx) => {
                      const matched = dialogueSystem.isChoiceTagMatched(ch);
                      const cleanLabel = ch.label.replace(/^\[[^\]]+\]\s*/, '');
                      const badge = ch.tag
                        ? matched
                          ? `<span class="badge" style="margin-right:6px">★ ${ch.tag}</span>`
                          : `<span class="badge" style="margin-right:6px;opacity:0.65">${ch.tag}</span>`
                        : '';
                      return `
                        <button class="dialogue-choice ${matched ? 'tag-matched' : ''}" data-choice-idx="${idx}">
                          ${badge}${cleanLabel}
                        </button>
                      `;
                    })
                    .join('')
                : `<button class="btn btn-primary" id="dlg-finish-btn">End Conversation</button>`
            }
          </div>
        </div>
      </div>
    `;

    container.querySelector('#dlg-shop-btn')?.addEventListener('click', () => {
      if (!shopId) return;
      audioSystem.playSfx('click');
      dialogueSystem.closeDialogue();
      gameStore.openShop(shopId);
    });
    container.querySelector('#dlg-close-btn')?.addEventListener('click', () => {
      audioSystem.playSfx('click');
      dialogueSystem.closeDialogue();
    });
    container.querySelector('#dlg-finish-btn')?.addEventListener('click', () => {
      audioSystem.playSfx('click');
      dialogueSystem.closeDialogue();
    });
    container.querySelectorAll<HTMLElement>('[data-choice-idx]').forEach((el) => {
      el.addEventListener('click', () => {
        audioSystem.playSfx('click');
        dialogueSystem.selectChoice(Number(el.dataset.choiceIdx));
      });
    });
  }
}
