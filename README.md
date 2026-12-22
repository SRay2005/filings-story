# Filings story (data logic; UI to come)

The company and all figures in `data/filings.json` are made up. Run: `npm install && npm test`

## Rules and assumptions
- Filed values are never corrected or rounded. Originals are kept beside standardised copies.
- Financial year is April to March. Slash dates are day first. Events sit in the year of their filing date.
- Same ID and same standardised values: counted once. Same ID, different values: both kept.
- Where a year has several sets of accounts, the latest filed is used.
- A tenfold revenue change between consecutive years is warned about, not corrected.
- Missing accounts and returns mean "not in this file", not "never filed". No late-filing judgement.
- Limits: 5 MB or 10,000 records (not yet load tested).

## See the page
Run `python3 -m http.server` in this folder and open http://localhost:8000 (opening the file directly will not work).
To deploy, push the folder to GitHub and turn on Pages for the main branch.
