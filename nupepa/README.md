# Nupepa — this day in Hawaiian newspapers

Standalone package for browsing [nupepa.org](https://www.nupepa.org) issues that match **today’s month and day** across historical years (e.g. July 17 → all July 17 issues, including *Ka Hoku o ka Pakipika*, 1862).

Designed so this folder can later split into its own app + Chrome extension pair.

## Why an extension?

`nupepa.org` sits behind Cloudflare. Server-side / headless `fetch` gets a challenge page. Scraping must run in a real browser session (content script) after you open the site once.

## Layout

| Path | Role |
|------|------|
| `shared/` | URL helpers, HTML parsers, compilation model (app + extension) |
| `shared/fixtures/` | Sample HTML + cached year/month availability |
| `extension/` | Chrome MV3 scraper + bridge to the Learn Languages web app |

## Compilation (scrape once)

Each year/month page is scraped **once**. Opening a month calendar collects **every day** in that month into a compilation:

- **Extension:** `chrome.storage.local` key `nupepaCompilation`
- **App (web):** IndexedDB (`learn-languages-nupepa`) — full archive is too large for localStorage
- **App (native):** AsyncStorage key `nupepa:v1:compilation`

**Fetch all** walks every linked year/month (~1744), skips anything already compiled, and saves the full archive. Later fetches only fill gaps. Pass `forceRescrape: true` to ignore the cache.

## Flow

1. Extension reads browse-by-date calendar (`CL2`) for available year/months (or uses the cached list).
2. For years not yet in the compilation, it opens each year-month page (`CL2.YYYY.MM`).
3. Content script scrapes all day cells and issue links in one visit.
4. Results merge into the compilation and are returned to the app tab (web), which persists them locally.

## Load the extension

1. Open [nupepa.org](https://www.nupepa.org) once in Chrome and pass the Cloudflare check.
2. Chrome → Extensions → Developer mode → **Load unpacked** → select `nupepa/extension` (reload after updates). **After every extension reload, refresh the app tab and any open nupepa.org tabs** — old content scripts cannot talk to the new extension (Chrome’s “Extension context invalidated”).
3. Run the Learn Languages web app (`npm run web`) and open the **Nupepa** tab.
4. Prefer **Quick fetch (1860–1870)** first (includes the July 17, 1862 *Ka Hoku o ka Pakipika* example), then **Fetch missing years** for the rest. Re-runs skip already compiled years.

## App tab

The Expo **Nupepa** tab has four modes:

| Mode | What it does |
|------|----------------|
| **Today** | Issues for today’s month/day + fetch controls |
| **By year** | Year × month grid like nupepa.org browse-by-date; tap a month to see its days |
| **By month** | Pick a month → each date’s issues across years |
| **By day** | Pick month + day → search that date across years |

Tap an issue to open the **in-app reader**: the **page spread** loads by default (two-page skim with Prev/Next). Selecting an article or page region opens the **section reader** below (fitted scan + OCR, with zoom). Long-press an issue (or use “Open full viewer”) for the live OpenSeadragon site.
