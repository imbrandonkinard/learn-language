import React from 'react';

import { McqQuestionReview } from '@/components/McqQuestionReview';
import { MatchPairsQuestionReview } from '@/components/MatchPairsQuestionReview';
import { WordBankQuestionReview } from '@/components/WordBankQuestionReview';
import type { Card } from '@/src/domain/types';
import { isMatchPairsCard, isMcqCard, isWordBankCard } from '@/src/domain/cardQuestion';

type Props = {
  card: Card;
  sessionKey: number;
  onAnswered: (correct: boolean) => void;
  /** When false, word-bank review renders `card.front` itself. */
  showWordBankPrompt?: boolean;
};

export function InteractiveCardReview({
  card,
  sessionKey,
  onAnswered,
  showWordBankPrompt = true,
}: Props) {
  if (isMatchPairsCard(card)) {
    return (
      <MatchPairsQuestionReview card={card} sessionKey={sessionKey} onAnswered={onAnswered} />
    );
  }
  if (isWordBankCard(card)) {
    return (
      <WordBankQuestionReview
        card={card}
        sessionKey={sessionKey}
        onAnswered={onAnswered}
        showPrompt={showWordBankPrompt}
      />
    );
  }
  if (isMcqCard(card)) {
    return <McqQuestionReview card={card} sessionKey={sessionKey} onAnswered={onAnswered} />;
  }
  return null;
}
