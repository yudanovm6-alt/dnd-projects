import { MODULE_ID, SOCKET, t, clientState } from './state.mjs';
import {
  openVoteWindow,
  closeVoteWindow,
  openResultsWindow,
  closeResultsWindow,
  refreshWindows,
} from './windows.mjs';

/*
 * Модель данных:
 *  activePoll (world setting): { id, question, options: [{id, label}], targets: [userId],
 *                                status: 'open' | 'closed' | 'revealed', results? }
 *  votes (world setting):      { [userId]: optionId }   — только у мастера в логике, клиенты их не читают
 *
 * Все изменения делает активный ГМ. Игроки шлют ему 'vote', ГМ рассылает 'state'
 * с публичным состоянием (без привязки голосов к игрокам).
 */

export function isActiveGM() {
  return game.user.isGM && game.users.activeGM?.id === game.user.id;
}

const getPoll = () => game.settings.get(MODULE_ID, 'activePoll');
const getVotes = () => foundry.utils.deepClone(game.settings.get(MODULE_ID, 'votes') ?? {});

/** Отправить сообщение остальным клиентам и обработать его локально. */
function emitAndHandle(msg) {
  const full = { ...msg, from: game.user.id };
  game.socket.emit(SOCKET, full);
  return handleMessage(full);
}

export async function handleMessage(msg) {
  if (!msg || typeof msg.type !== 'string') return;

  switch (msg.type) {
    case 'vote':
      if (isActiveGM()) await recordVote(msg);
      return;
    case 'request-state':
      if (isActiveGM()) await broadcastState();
      return;
    case 'state': {
      // Принимаем состояние только от ГМ, чтобы игрок не мог подделать опрос.
      const sender = game.users.get(msg.from);
      if (!sender?.isGM) return;
      applyState(msg);
      return;
    }
  }
}

/* ---------- Клиентская часть ---------- */

function applyState({ poll, count, total }) {
  clientState.poll = poll ?? null;
  clientState.count = count ?? 0;
  clientState.total = total ?? 0;

  if (!poll) {
    closeVoteWindow();
    closeResultsWindow();
    clientState.myVote = null;
    clientState.myVotePollId = null;
    refreshWindows();
    return;
  }

  if (poll.id !== clientState.myVotePollId) {
    clientState.myVote = null;
    clientState.myVotePollId = poll.id;
  }

  switch (poll.status) {
    case 'open':
      closeResultsWindow();
      if (poll.targets.includes(game.user.id)) {
        // Если игрок сам закрыл окно, не открываем его снова на каждом обновлении счётчика.
        if (clientState.dismissedPollId !== poll.id) openVoteWindow();
        else refreshWindows();
      } else {
        closeVoteWindow();
      }
      break;

    case 'closed':
      closeVoteWindow();
      refreshWindows();
      break;

    case 'revealed':
      closeVoteWindow();
      if (clientState.lastRevealedId !== poll.id) {
        clientState.lastRevealedId = poll.id;
        openResultsWindow();
        speakResults(poll);
      } else {
        refreshWindows();
      }
      break;
  }
}

/** Игрок (или ГМ) просит актуальное состояние, например после входа в игру. */
export function requestState() {
  game.socket.emit(SOCKET, { type: 'request-state', from: game.user.id });
}

export function castVote(optionId) {
  const poll = clientState.poll;
  if (!poll || poll.status !== 'open') {
    ui.notifications.warn(t('Closed'));
    return;
  }
  clientState.myVote = optionId;
  clientState.myVotePollId = poll.id;
  emitAndHandle({ type: 'vote', pollId: poll.id, optionId });
  refreshWindows();
}

function speakResults(poll) {
  if (!game.settings.get(MODULE_ID, 'speak')) return;
  if (!('speechSynthesis' in window)) return;

  const r = poll.results;
  let text = t('SpeakIntro') + t('SpeakQuestion', { question: poll.question });
  for (const o of poll.options) {
    text += t('SpeakOption', { label: o.label, count: r.counts[o.id] ?? 0 });
  }
  text += t('SpeakNotVoted', { count: r.notVoted });

  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = game.i18n.lang === 'ru' ? 'ru-RU' : 'en-US';
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utter);
}

/* ---------- Серверная (ГМ) часть ---------- */

async function recordVote({ pollId, optionId, from }) {
  const poll = getPoll();
  if (!poll || poll.id !== pollId || poll.status !== 'open') return;
  if (!poll.targets.includes(from)) return;
  if (!poll.options.some(o => o.id === optionId)) return;

  const votes = getVotes();
  votes[from] = optionId;
  await game.settings.set(MODULE_ID, 'votes', votes);
  await broadcastState();
}

export async function broadcastState() {
  const poll = getPoll();
  const votes = getVotes();
  const targets = poll?.targets ?? [];
  const count = targets.filter(id => votes[id]).length;
  return emitAndHandle({ type: 'state', poll, count, total: targets.length });
}

export async function createPoll({ question, labels, targets }) {
  const poll = {
    id: foundry.utils.randomID(),
    question,
    options: labels.map((label, i) => ({ id: `o${i}`, label })),
    targets,
    status: 'open',
    createdAt: Date.now(),
  };
  await game.settings.set(MODULE_ID, 'votes', {});
  await game.settings.set(MODULE_ID, 'activePoll', poll);
  return broadcastState();
}

export async function closePoll() {
  const poll = getPoll();
  if (!poll || poll.status !== 'open') return;
  poll.status = 'closed';
  await game.settings.set(MODULE_ID, 'activePoll', poll);
  return broadcastState();
}

export async function revealPoll() {
  const poll = getPoll();
  if (!poll || poll.status === 'revealed') return;

  const votes = getVotes();
  const counts = Object.fromEntries(poll.options.map(o => [o.id, 0]));
  let voted = 0;
  for (const userId of poll.targets) {
    const opt = votes[userId];
    if (opt && counts[opt] !== undefined) {
      counts[opt]++;
      voted++;
    }
  }

  poll.status = 'revealed';
  poll.results = { counts, voted, notVoted: poll.targets.length - voted };
  await game.settings.set(MODULE_ID, 'activePoll', poll);
  await broadcastState();
  await postResultsToChat(poll);
}

export async function resetPoll() {
  await game.settings.set(MODULE_ID, 'votes', {});
  await game.settings.set(MODULE_ID, 'activePoll', null);
  return broadcastState();
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

async function postResultsToChat(poll) {
  const r = poll.results;
  const rows = poll.options.map(o => `<li>${esc(o.label)}: <b>${r.counts[o.id] ?? 0}</b></li>`).join('');
  const content = `<div class="dsv-chat"><h3>${esc(t('ChatResults'))}: ${esc(poll.question)}</h3>`
    + `<ul>${rows}</ul><p><i>${esc(t('NotVoted'))}: ${r.notVoted}</i></p></div>`;
  return ChatMessage.create({ content, speaker: { alias: t('ChatAlias') } });
}
