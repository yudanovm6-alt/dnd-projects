export const MODULE_ID = 'dnd-session-vote';
export const SOCKET = `module.${MODULE_ID}`;

/** Локализация с префиксом DSV. */
export function t(key, data) {
  const path = `DSV.${key}`;
  return data ? game.i18n.format(path, data) : game.i18n.localize(path);
}

/**
 * Состояние на стороне клиента. Сюда попадает только публичная информация:
 * сам опрос (без голосов), количество проголосовавших и свой выбор.
 */
export const clientState = {
  poll: null,
  count: 0,
  total: 0,
  myVote: null,
  myVotePollId: null,
  dismissedPollId: null,
  lastRevealedId: null,
};
