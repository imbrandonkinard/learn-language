# Learn Languages — Card Capture (Chrome Extension)

Capture vocabulary and phrases from multiple sources and send them to your [Learn Languages](..) app for spaced-repetition review.

## Sources

| Source | How it works | Default deck | Question types |
|--------|----------------|--------------|----------------|
| **Duolingo** | Auto-capture during lessons + floating **Save card** button | `Duolingo — Spanish` (etc.) | Mapped from exercise type (see below) |
| **Wehewehe** | Open a dictionary entry → **Add card** → **Parse this page** | `Wehewehe — Hawaiian` | Flashcard |
| **Newspaper clip** | Highlight text → **Selection → front/back**; notes get article URL | `Newspaper` | Flashcard |
| **Manual / other** | Type front/back yourself on the **Add card** tab | `Imported` | Your choice |

### Duolingo → question type mapping

| Duolingo exercise | App type |
|-------------------|----------|
| Translate, listen, speak | Flashcard |
| Select translation (4 options) | 4 text choices |
| Select the correct meaning (2–3 options) | Text choices (native prompt → target options) |
| Select the matching pairs | Match pairs (one card, tap-to-match in review) |
| Definition / picture choice | 4 picture choices |

## Install

1. Start the web app: `npm run web` → [http://localhost:8085](http://localhost:8085)
2. Chrome → **Extensions** → **Developer mode** → **Load unpacked**
3. Select the `chrome-extension/` folder
4. Pin the extension

## Workflow

### Duolingo
1. Do a lesson on duolingo.com
2. Cards queue automatically (badge shows count)
3. Extension popup → **Send to app**

### Wehewehe / newspaper / any site
1. Open the page (dictionary entry, article, etc.)
2. Extension popup → **Add card** tab
3. Choose **Source** (auto-detected when possible)
4. **Parse this page** or **Selection → front/back**
5. **Add to queue** → **Send to app**

### Mixed queue
Cards group by **source + deck** when syncing. Duolingo and Wehewehe cards can sync in one click into separate decks.

## Sync to iPhone / iPad

The extension talks to the **web app only** (localhost). To get cards on iOS:

1. Configure Supabase in the app (see project `.env.example` and `supabase/schema.sql`)
2. Sign in under **Cloud sync** on **web** and on **iOS** with the same account
3. **Send to app** from the extension — cards import locally and **upload to the cloud automatically**
4. Open the iOS app (or bring it to the foreground) — it **pulls** if the cloud copy is newer

If you are not signed in on web, import still works locally but you will see a prompt to sign in for iOS sync.

## Add card form

- **Source** — tags cards and picks default deck name
- **Question type** — Flashcard, 4 text choices, or 4 picture choices (Kipaepae-style)
- **Deck name** — optional override
- **MCQ fields** — four options; correct answer must match the **Answer** field for text MCQ

## Settings

**App URL** — default `http://localhost:8085/decks`

## Troubleshooting

| Problem | Fix |
|---------|-----|
| Timed out waiting for app | Run `npm run web`, keep Decks tab open |
| Parse this page does nothing | Reload the tab; extension needs permission on that site |
| Picture MCQ missing images | Duolingo CDN images are fetched at sync time — needs network |
| Wrong front/back | Edit in queue (remove + re-add) or fix in the app deck editor |

## Files

| File | Role |
|------|------|
| `sources.js` | Source presets + Duolingo question-type map |
| `content-duolingo.js` | Duolingo API sniff + capture button |
| `content-capture.js` | Wehewehe, newspaper, selection capture |
| `content-app.js` | Web app import bridge |
| `background.js` | Queue, grouping, image fetch at sync |
| `popup.*` | Queue + manual add UI |

App bridge: `src/extension/mergeImport.ts`, `components/ExtensionImportBridge.tsx`
