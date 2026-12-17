import { GameState, PlayerId } from './types';

export const HIDDEN_CARD_ID = '__HIDDEN__';

/**
 * Produces a peer-safe copy of the authoritative GameState for a specific player.
 * Hides the opponent's hand, deck order, face-down Set row card identities,
 * and private opponent pendingInteraction candidates so remote peers cannot peek.
 */
export function sanitizeGameStateForPlayer(
  state: GameState,
  viewerId: PlayerId
): GameState {
  const opponentId: PlayerId = viewerId === 'player1' ? 'player2' : 'player1';
  const opp = state.players[opponentId];

  const sanitizedOpp = {
    ...opp,
    hand: opp.hand.map(() => HIDDEN_CARD_ID),
    deck: opp.deck.map(() => HIDDEN_CARD_ID),
    setRow: opp.setRow.map((s) => ({
      ...s,
      cardId: HIDDEN_CARD_ID,
    })),
  };

  let sanitizedInteraction = state.pendingInteraction;
  if (sanitizedInteraction && sanitizedInteraction.playerId !== viewerId) {
    sanitizedInteraction =
      sanitizedInteraction.preventionKind === 'SLEIGHT_OF_HAND'
        ? {
            ...sanitizedInteraction,
            sourceCardId: undefined,
            sourceInstanceId: undefined,
            preventionKind: undefined,
            title: 'Opponent Decision',
            description: 'Waiting for opponent...',
            candidateIds: [],
          }
        : {
            ...sanitizedInteraction,
            candidateIds: [],
          };
  }

  return {
    ...state,
    players: {
      ...state.players,
      [opponentId]: sanitizedOpp,
    },
    pendingInteraction: sanitizedInteraction,
  };
}
