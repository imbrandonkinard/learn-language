# Learn Languages (Spaced Repetition)

An offline-first language learning app built with Expo + React Native.

## What’s “academically backed” here

This app schedules reviews using an **SM-2 style spaced repetition algorithm** (the classic SuperMemo algorithm family), which adjusts a card’s interval based on graded recall quality.

- SM-2 description: Wozniak, P. A. (1990). *Optimization of learning* (SuperMemo).
- Spacing effect / distributed practice: Cepeda, N. J., Pashler, H., Vul, E., Wixted, J. T., & Rohrer, D. (2006). *Distributed practice in verbal recall tasks: A review and quantitative synthesis*. Psychological Bulletin, 132(3), 354–380.
- Retrieval practice / testing effect: Roediger, H. L., & Karpicke, J. D. (2006). *Test-enhanced learning*. Psychological Science, 17(3), 249–255.

## App structure

- **Decks**: Create decks and add prompt/answer cards.
- **Review**: Study due cards and grade your recall (Again/Hard/Good/Easy).
- **Stats**: Streak + simple counts.

## Development

Node \(React Native/Metro\) may warn if you’re below the required patch version. If you hit startup issues, upgrade Node to **>= 20.19.4**.

```bash
npm install
npm run start
```

