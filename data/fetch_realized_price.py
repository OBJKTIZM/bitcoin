#!/usr/bin/env python3
"""Fetch Bitcoin's daily realized price into data/realized_price.csv.

Realized price is the average price at which every coin last moved on-chain
(realized cap / supply). Coin Metrics' free community API does not serve
realized cap itself, but it does serve price (PriceUSD) and MVRV
(CapMVRVCur = market cap / realized cap). Market cap is price x supply, so

    realized price = PriceUSD / CapMVRVCur

No API key, standard library only. Rerun to refresh, then rebuild the app:

    python3 data/fetch_realized_price.py
"""
import csv
import json
import os
import urllib.request

URL = (
    "https://community-api.coinmetrics.io/v4/timeseries/asset-metrics"
    "?assets=btc&metrics=PriceUSD,CapMVRVCur&start_time=2009-01-01"
    "&page_size=10000&frequency=1d"
)
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "realized_price.csv")


def fetch_all(url):
    rows = []
    while url:
        with urllib.request.urlopen(url, timeout=60) as r:
            page = json.load(r)
        rows.extend(page.get("data", []))
        url = page.get("next_page_url")
    return rows


def num(v):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if x > 0 else None


def main():
    out = []
    for r in fetch_all(URL):
        price, mvrv = num(r.get("PriceUSD")), num(r.get("CapMVRVCur"))
        if price is None or mvrv is None:
            continue  # Coin Metrics has no MVRV before 2010-07-18
        out.append((r["time"][:10], price / mvrv, mvrv))
    out.sort()
    with open(OUT, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["date", "realized_price", "mvrv"])
        for d, rp, m in out:
            # Cents, or more decimals while the price is under $1 (2010-11).
            w.writerow([d, f"{rp:.2f}" if rp >= 1 else f"{rp:.6f}", f"{m:.4f}"])
    print(f"{len(out)} days, {out[0][0]} to {out[-1][0]} -> {OUT}")
    print(f"latest realized price: ${out[-1][1]:,.2f}")


if __name__ == "__main__":
    main()
