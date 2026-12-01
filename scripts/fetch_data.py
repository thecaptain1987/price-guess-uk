"""Build data/properties.json from HM Land Registry Price Paid Data.

1. Download the yearly file once (about 90 MB, not committed):
   http://prod.publicdata.landregistry.gov.uk.s3-website-eu-west-1.amazonaws.com/pp-2026.csv
2. Run:  python scripts/fetch_data.py path/to/pp-2026.csv

Keeps ordinary residential sales (category A), samples a spread across every
county and property type, strips house/flat numbers, and adds approximate
map coordinates from postcodes.io (postcode centroid, rounded to ~100 m).
"""
import csv
import json
import math
import random
import sys
import time
import urllib.request
from collections import defaultdict
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "data" / "properties.json"
TARGET = 5000
TYPES = {"D": "Detached house", "S": "Semi-detached house", "T": "Terraced house", "F": "Flat"}
UA = {"User-Agent": "price-guess-uk-data-builder/1.0", "Content-Type": "application/json"}

# Price Paid CSV columns (no header row)
ID, PRICE, DATE, POSTCODE, PTYPE, NEW, TENURE, PAON, SAON, STREET, LOCALITY, TOWN, DISTRICT, COUNTY, CATEGORY, STATUS = range(16)


SMALL = {"of", "the", "and", "upon", "on", "in", "le", "by", "under", "with", "next", "en", "at", "cum", "de"}


def nice_case(s):
    """'CITY OF DERBY' -> 'City of Derby', "ST JOHN'S ROAD" -> "St John's Road"."""
    words = []
    for i, w in enumerate(s.lower().split()):
        if i and w in SMALL:
            words.append(w)
        else:
            words.append("-".join(p[:1].upper() + p[1:] for p in w.split("-")))
    return " ".join(words)


def usable(r):
    if len(r) < 16 or r[CATEGORY] != "A" or r[PTYPE] not in TYPES or not r[STREET] or not r[POSTCODE]:
        return False
    try:
        return 40_000 <= int(r[PRICE]) <= 5_000_000
    except ValueError:
        return False


def sample(rows):
    by_county = defaultdict(list)
    for r in rows:
        by_county[r[COUNTY]].append(r)
    # sqrt weighting: big counties still get more, small ones aren't drowned out
    weights = {c: math.sqrt(len(v)) for c, v in by_county.items()}
    total_w = sum(weights.values())
    picked = []
    for county, items in by_county.items():
        quota = max(3, round(TARGET * 1.1 * weights[county] / total_w))  # 10% spare for geocode misses
        random.shuffle(items)
        by_type = {t: [r for r in items if r[PTYPE] == t] for t in TYPES}
        chosen = []
        while len(chosen) < quota and any(by_type.values()):
            for t in TYPES:  # round-robin so each county has a mix of types
                if by_type[t] and len(chosen) < quota:
                    chosen.append(by_type[t].pop())
        picked += chosen
    return picked


def geocode(postcodes):
    out = {}
    for i in range(0, len(postcodes), 100):
        body = json.dumps({"postcodes": postcodes[i:i + 100]}).encode()
        req = urllib.request.Request("https://api.postcodes.io/postcodes", data=body, headers=UA)
        with urllib.request.urlopen(req, timeout=60) as resp:
            res = json.loads(resp.read())
        for item in res["result"]:
            r = item["result"]
            if r:
                out[item["query"]] = (round(r["latitude"], 3), round(r["longitude"], 3))
        time.sleep(0.3)
    return out


def main(path):
    random.seed(2026)
    with open(path, newline="", encoding="utf-8") as f:
        rows = [r for r in csv.reader(f) if usable(r)]
    print(f"{len(rows):,} usable sales")
    picked = sample(rows)
    print(f"sampled {len(picked):,} across {len({r[COUNTY] for r in picked})} counties; geocoding...")
    geo = geocode(sorted({r[POSTCODE] for r in picked}))

    props = []
    for r in picked:
        if r[POSTCODE] not in geo:
            continue
        lat, lng = geo[r[POSTCODE]]
        props.append({
            "price": int(r[PRICE]),
            "date": r[DATE][:10],
            "type": TYPES[r[PTYPE]],
            "newBuild": r[NEW] == "Y",
            "tenure": "Freehold" if r[TENURE] == "F" else "Leasehold",
            "street": nice_case(r[STREET]),            # no house/flat number
            "town": nice_case(r[TOWN] or r[DISTRICT]),
            "county": nice_case(r[COUNTY]),
            "postcodeDistrict": r[POSTCODE].split(" ")[0],
            "lat": lat,
            "lng": lng,
        })
    random.shuffle(props)
    props = props[:TARGET]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(props, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {len(props):,} properties ({OUT.stat().st_size / 1e6:.1f} MB) to {OUT}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
