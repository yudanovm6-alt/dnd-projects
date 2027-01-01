import { MODULE_ID, t, clientState } from './state.mjs';
import { castVote, createPoll, closePoll, revealPoll, resetPoll } from './poll.mjs';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const tpl = name => `modules/${MODULE_ID}/templates/${name}.hbs`;

const STATUS_KEYS = { open: 'StatusOpen', closed: 'StatusClosed', revealed: 'StatusRevealed' };

/* ---------- Окно голосования (игрок) ---------- */

export class VoteWindow extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'dsv-vote',
    classes: ['dsv-window'],
    tag: 'div',
    window: { title: 'DSV.VoteTitle', resizable: false },
    position: { width: 440, height: 'auto' },
    actions: { vote: VoteWindow.onVote },
  };

  static PARTS = { main: { template: tpl('vote') } };

  async _prepareContext() {
    const poll = clientState.poll;
    const options = (poll?.options ?? []).map(o => ({ ...o, selected: o.id === clientState.myVote }));
    return {
      poll,
      options,
      isOpen: poll?.status === 'open',
      myLabel: poll?.options.find(o => o.id === clientState.myVote)?.label,
      count: clientState.count,
      total: clientState.total,
    };
  }

  static onVote(event, target) {
    castVote(target.dataset.option);
  }

  async _onClose(options) {
    clientState.dismissedPollId = clientState.poll?.id ?? null;
    return super._onClose(options);
  }
}

/* ---------- Окно результатов (игрок и ГМ) ---------- */

export class ResultsWindow extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'dsv-results',
    classes: ['dsv-window'],
    tag: 'div',
    window: { title: 'DSV.ResultsTitle', resizable: false },
    position: { width: 440, height: 'auto' },
  };

  static PARTS = { main: { template: tpl('results') } };

  async _prepareContext() {
    const poll = clientState.poll;
    const r = poll?.results;
    const rows = (poll?.options ?? []).map(o => {
      const count = r?.counts[o.id] ?? 0;
      return {
        label: o.label,
        count,
        percent: r?.voted ? Math.round((100 * count) / r.voted) : 0,
      };
    });
    return { poll, rows, notVoted: r?.notVoted ?? 0 };
  }
}

/* ---------- Панель мастера ---------- */

export class GMPanel extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'dsv-gm',
    classes: ['dsv-window'],
    tag: 'form',
    window: { title: 'DSV.PanelTitle', resizable: true },
    position: { width: 480, height: 'auto' },
    form: { handler: GMPanel.onSubmit, submitOnChange: false, closeOnSubmit: false },
    actions: {
      closePoll: GMPanel.onClosePoll,
      reveal: GMPanel.onReveal,
      reset: GMPanel.onReset,
    },
  };

  static PARTS = { main: { template: tpl('gm-panel') } };

  async _prepareContext() {
    const poll = clientState.poll;
    const players = game.users.filter(u => !u.isGM).map(u => ({ id: u.id, name: u.name }));
    return {
      poll,
      hasPoll: !!poll,
      isOpen: poll?.status === 'open',
      isRevealed: poll?.status === 'revealed',
      statusLabel: poll ? t(STATUS_KEYS[poll.status]) : '',
      count: clientState.count,
      total: clientState.total,
      players,
    };
  }

  static async onSubmit(event, form, formData) {
    const data = formData.object;
    const question = String(data.question ?? '').trim();
    const labels = String(data.options ?? '')
      .split('\n')
      .map(s => s.trim())
      .filter(Boolean);
    if (!question || labels.length < 2) {
      ui.notifications.warn(t('ErrorOptions'));
      return;
    }

    const targets = data.target === 'all'
      ? game.users.filter(u => !u.isGM).map(u => u.id)
      : [data.target].filter(id => game.users.get(id) && !game.users.get(id).isGM);
    if (!targets.length) {
      ui.notifications.warn(t('ErrorNoTargets'));
      return;
    }

    await createPoll({ question, labels, targets });
    refreshWindows();
  }

  static onClosePoll() {
    return closePoll();
  }

  static onReveal() {
    return revealPoll();
  }

  static onReset() {
    return resetPoll();
  }
}

/* ---------- Управление окнами ---------- */

let voteWin = null;
let resultsWin = null;
let gmWin = null;

export function openVoteWindow() {
  voteWin ??= new VoteWindow();
  voteWin.render({ force: true });
}

export function closeVoteWindow() {
  if (voteWin?.rendered) voteWin.close();
}

export function openResultsWindow() {
  resultsWin ??= new ResultsWindow();
  resultsWin.render({ force: true });
}

export function closeResultsWindow() {
  if (resultsWin?.rendered) resultsWin.close();
}

/** Кнопка «Голосование» у игрока: показать текущее голосование или результаты. */
export function openPlayerWindow() {
  const poll = clientState.poll;
  if (poll?.status === 'open' && poll.targets.includes(game.user.id)) openVoteWindow();
  else if (poll?.status === 'revealed') openResultsWindow();
  else if (poll?.status === 'closed') ui.notifications.info(t('WaitResults'));
  else ui.notifications.info(t('NoPoll'));
}

export function openGMPanel() {
  if (!game.user.isGM) return;
  gmWin ??= new GMPanel();
  gmWin.render({ force: true });
}

export function refreshWindows() {
  for (const w of [voteWin, resultsWin, gmWin]) {
    if (w?.rendered) w.render();
  }
}
