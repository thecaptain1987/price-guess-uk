# Price Guess UK 🏠

A daily browser game: 5 real homes that sold in England & Wales in 2026. Guess what each one went for, score up to 500, and share your result.

- Plain HTML/CSS/JS, no build step. Open with any static server, e.g. `python -m http.server`.
- Everyone gets the same 5 houses each day (seeded from the puzzle number; puzzle #1 = 1 Dec 2026, UK time).
- Progress and stats are kept in the player's browser.

## Data

`data/properties.json` is built by `python scripts/fetch_data.py` from HM Land Registry Price Paid Data (standard sales, 2026), with approximate coordinates from [postcodes.io](https://postcodes.io). House and flat numbers are removed.

Contains HM Land Registry data © Crown copyright and database right 2026. This data is licensed under the Open Government Licence v3.0. Contains OS data © Crown copyright and database right 2026. Contains Royal Mail data © Royal Mail copyright and database right 2026. Source: Office for National Statistics licensed under the Open Government Licence v3.0. Map tiles © OpenStreetMap contributors.
