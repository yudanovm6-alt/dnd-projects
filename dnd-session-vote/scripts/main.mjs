import { MODULE_ID, SOCKET, t } from './state.mjs';
import { handleMessage, requestState } from './poll.mjs';
import { openGMPanel, openPlayerWindow } from './windows.mjs';

Hooks.once('init', () => {
  game.settings.register(MODULE_ID, 'activePoll', {
    scope: 'world',
    config: false,
    type: Object,
    default: null,
  });

  game.settings.register(MODULE_ID, 'votes', {
    scope: 'world',
    config: false,
    type: Object,
    default: {},
  });

  game.settings.register(MODULE_ID, 'speak', {
    name: 'DSV.SettingSpeak',
    hint: 'DSV.SettingSpeakHint',
    scope: 'client',
    config: true,
    type: Boolean,
    default: true,
  });
});

Hooks.once('ready', () => {
  game.socket.on(SOCKET, msg => handleMessage(msg));

  const mod = game.modules.get(MODULE_ID);
  if (mod) mod.api = { openGMPanel, openPlayerWindow };

  addToggleButton();

  // Игрок, который зашёл во время уже идущего голосования, должен получить его состояние.
  if (!game.user.isGM) requestState();
});

function addToggleButton() {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'dsv-toggle';
  btn.className = 'dsv-toggle';
  btn.innerHTML = `<i class="fa-solid fa-square-poll-vertical"></i> ${t('ButtonLabel')}`;
  btn.addEventListener('click', () => (game.user.isGM ? openGMPanel() : openPlayerWindow()));
  document.body.append(btn);
}
