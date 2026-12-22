# Filings story

The company and all figures in `data/filings.json` are made up. Run: `npm install && npm test`

## Rules and assumptions
- Filed values are never corrected or rounded. Originals are kept beside standardised copies. (In the UI, bar widths and year-on-year percentage changes are approximate for display only.)
- Financial year is April to March. Slash dates are day first. Events sit in the year of their filing date.
- Same ID and same standardised values: counted once. Same ID, different values: both kept.
- Where a year has several sets of accounts, the latest filed is used.
- A tenfold revenue change between consecutive years is warned about, not corrected.
- Missing accounts and returns mean "not in this file", not "never filed". No late-filing judgement.
- Limits: 5 MB or 10,000 records (not yet load tested).

## See the page
Run `python3 -m http.server` (or `python -m http.server` on Windows) in this folder and open http://localhost:8000 (opening the file directly will not work).
The page loads `lossless-json` from jsDelivr and `Geist` fonts from Google Fonts, so it needs internet access to load; your filings file is read locally in the browser and is never uploaded.
To deploy, turn on GitHub Pages for the `main` branch in the repository settings (live at `https://sray2005.github.io/filings-story/` once enabled).
