#!/usr/bin/env python3
"""Compute halving-cycle anchors, phase boundaries and offset stats from btc_daily.csv.

Usage (from the data/ folder):
    python3 compute_cycles.py            # reads btc_daily.csv + btc_halvings.csv, writes derived/
    python3 compute_cycles.py --config my_config.json

Standard library only. Every rule is a parameter in derived/config.json, so the
phase boxes can be tweaked and recomputed without touching code.

Phases per cycle (start event -> next halving):
  Bull     : cycle start (halving, or genesis for cycle 0) -> cycle TOP
  Bear     : TOP -> cycle LOW
  Floor    : LOW -> first day price holds above its N-day average (default 200d, held 14d)
  Recovery : end of Floor -> peak before the first >=X% close drawdown (default 20%)
  Runway   : end of Recovery -> next halving
"""
import csv, json, os, sys, statistics
from datetime import date, timedelta

HERE = os.path.dirname(os.path.abspath(__file__))

DEFAULT_CONFIG = {
    "anchor_price_field": "intraday",      # "intraday" (high/low) or "close"
    "top_search_days_after_start": 730,     # top = highest price within this window after the cycle start
    "floor_ma_days": 200,                   # Floor ends when close > N-day simple moving average of closes...
    "floor_hold_days": 14,                  # ...for this many consecutive days
    "recovery_drawdown_pct": 20.0,          # Recovery ends at the running-max close before the first drop of this size
    "meme_offset_days": 500,                # the original meme's sell/buy offset
    "genesis_date": "2009-01-03",
    "best_fit_cycles": [2, 3, 4],           # cycles used for the best-fit sell offset (cycle 1 top came early)
    "best_fit_low_cycles": [1, 2, 3],       # complete cycles used for the best-fit buy offset
}

PHASES = ["Bull", "Bear", "Floor", "Recovery", "Runway"]


def d(s):
    return date.fromisoformat(s)


def load_prices(path):
    rows = []
    with open(path, newline="") as f:
        for r in csv.DictReader(f):
            close = float(r["close"]) if r["close"] else None
            hi = float(r["high"]) if r["high"] else close
            lo = float(r["low"]) if r["low"] else close
            rows.append({"date": d(r["date"]), "close": close, "high": hi, "low": lo,
                         "source": r["source"], "flag": r["flag"]})
    return rows


def load_halvings(path):
    out = []
    with open(path, newline="") as f:
        for r in csv.DictReader(f):
            out.append({"height": int(r["height"]), "date": d(r["timestamp_utc"][:10]),
                        "estimated": r["estimated"].strip().lower() == "yes"})
    return out


def sma(values, n):
    out, s = [None] * len(values), 0.0
    for i, v in enumerate(values):
        s += v
        if i >= n:
            s -= values[i - n]
        if i >= n - 1:
            out[i] = s / n
    return out


def r2(x, nd=2):
    if x is None:
        return ""
    if abs(x) < 1:
        return f"{x:.6g}"
    return f"{x:.{nd}f}"


def main():
    cfg = dict(DEFAULT_CONFIG)
    if "--config" in sys.argv:
        with open(sys.argv[sys.argv.index("--config") + 1]) as f:
            cfg.update(json.load(f))

    prices = load_prices(os.path.join(HERE, "btc_daily.csv"))
    halvings = load_halvings(os.path.join(HERE, "btc_halvings.csv"))
    idx = {p["date"]: i for i, p in enumerate(prices)}
    closes = [p["close"] for p in prices]
    ma = sma(closes, cfg["floor_ma_days"])
    last_day = prices[-1]["date"]
    use_intraday = cfg["anchor_price_field"] == "intraday"
    # Bad prints flagged 'anomaly' never set an anchor.
    def hi(p): return (p["high"] if use_intraday else p["close"]) if p["flag"] != "anomaly" else p["close"]
    def lo(p): return (p["low"] if use_intraday else p["close"]) if p["flag"] != "anomaly" else p["close"]

    def price_on(day):
        i = idx.get(day)
        return prices[i]["close"] if i is not None else None

    starts = [{"date": d(cfg["genesis_date"]), "label": "Genesis", "estimated": False}] + \
             [{"date": h["date"], "label": f"H{n}", "estimated": h["estimated"]} for n, h in enumerate(halvings, 1)]

    cycles, phases = [], []
    for c in range(len(starts) - 1):
        start, end = starts[c], starts[c + 1]
        complete = end["date"] <= last_day
        # Cycle 0 starts at genesis (no halving, no price until Oct 2009): search the whole span for its top.
        span = (end["date"] - start["date"]).days if c == 0 else cfg["top_search_days_after_start"]
        window_end = min(end["date"], last_day, start["date"] + timedelta(days=span))
        seg = [p for p in prices if start["date"] <= p["date"] <= window_end]
        top = max(seg, key=hi)
        after_top = [p for p in prices if top["date"] < p["date"] < min(end["date"], last_day + timedelta(days=1))]
        low = min(after_top, key=lo) if after_top else None

        # Floor end: first day of N consecutive closes above the moving average, after the low
        floor_end = None
        if low:
            run = 0
            for i in range(idx[low["date"]] + 1, len(prices)):
                p = prices[i]
                if p["date"] >= end["date"]:
                    break
                if ma[i] is not None and p["close"] > ma[i]:
                    run += 1
                    if run == cfg["floor_hold_days"]:
                        floor_end = prices[i - cfg["floor_hold_days"] + 1]
                        break
                else:
                    run = 0

        # Recovery end: running-max close before the first X% drawdown (else max close before halving)
        rec_end = None
        if floor_end:
            peak, confirmed = None, False
            for i in range(idx[floor_end["date"]], len(prices)):
                p = prices[i]
                if p["date"] >= end["date"]:
                    break
                if peak is None or p["close"] > peak["close"]:
                    peak = p
                elif p["close"] <= peak["close"] * (1 - cfg["recovery_drawdown_pct"] / 100):
                    confirmed = True
                    break
            if peak and (confirmed or complete):
                rec_end = peak

        n = c  # cycle number: 0 = genesis..H1, 1 = H1..H2, ...
        start_price = price_on(start["date"])
        cyc = {
            "cycle": n,
            "label": f"{start['label']} → {end['label']}",
            "start_event": start["label"], "start_date": start["date"].isoformat(),
            "start_price": r2(start_price),
            "end_event": end["label"], "end_date": end["date"].isoformat(),
            "end_estimated": "yes" if end["estimated"] else "no",
            "status": "complete" if complete else "in_progress",
            "top_date": top["date"].isoformat(), "top_price": r2(hi(top)), "top_close": r2(top["close"]),
            "days_start_to_top": (top["date"] - start["date"]).days,
            "low_date": low["date"].isoformat() if low else "",
            "low_price": r2(lo(low)) if low else "", "low_close": r2(low["close"]) if low else "",
            "low_confirmed": "yes" if (low and complete) else "no",
            "days_top_to_low": (low["date"] - top["date"]).days if low else "",
            "days_low_to_next_halving": (end["date"] - low["date"]).days if low else "",
            "drawdown_pct": r2((lo(low) / hi(top) - 1) * 100, 1) if low else "",
            "cycle_length_days": (end["date"] - start["date"]).days,
        }
        cycles.append(cyc)

        # Phase rows (confirmed boundaries only; projections filled in below)
        bounds = [start["date"], top["date"], low["date"] if low else None,
                  floor_end["date"] if floor_end else None, rec_end["date"] if rec_end else None, end["date"]]
        for k, name in enumerate(PHASES):
            s, e = bounds[k], bounds[k + 1]
            phases.append({"cycle": n, "phase": name, "order": k + 1, "start_date": s, "end_date": e,
                           "status": None, "_complete": complete})

    # ---- Offsets: meme vs best fit ----
    by = {c["cycle"]: c for c in cycles}
    tops = [by[c]["days_start_to_top"] for c in cfg["best_fit_cycles"] if c in by]
    lows = [by[c]["days_low_to_next_halving"] for c in cfg["best_fit_low_cycles"] if c in by and by[c]["days_low_to_next_halving"] != ""]
    sell_fit, buy_fit = round(statistics.median(tops)), round(statistics.median(lows))
    offsets_summary = {
        "meme_offset_days": cfg["meme_offset_days"],
        "sell_best_fit_days": sell_fit, "sell_range_days": [min(tops), max(tops)],
        "sell_cycles_used": cfg["best_fit_cycles"],
        "buy_best_fit_days": buy_fit, "buy_range_days": [min(lows), max(lows)],
        "buy_cycles_used": cfg["best_fit_low_cycles"],
        "note": "Days measured from the halving to the intraday top, and from the intraday low to the next halving. Cycle 1's top (367 d) is excluded from the sell fit as an early outlier; it is still shown per cycle.",
    }
    offsets = []
    for c in cycles:
        if c["cycle"] == 0:
            continue
        sd, ed = d(c["start_date"]), d(c["end_date"])
        row = {"cycle": c["cycle"], "halving_date": c["start_date"], "next_halving_date": c["end_date"],
               "next_halving_estimated": c["end_estimated"],
               "sell_meme_date": (sd + timedelta(days=cfg["meme_offset_days"])).isoformat(),
               "sell_fit_date": (sd + timedelta(days=sell_fit)).isoformat(),
               "sell_window_start": (sd + timedelta(days=min(tops))).isoformat(),
               "sell_window_end": (sd + timedelta(days=max(tops))).isoformat(),
               "actual_top_date": c["top_date"],
               "top_error_meme_days": (d(c["top_date"]) - (sd + timedelta(days=cfg["meme_offset_days"]))).days,
               "top_error_fit_days": (d(c["top_date"]) - (sd + timedelta(days=sell_fit))).days,
               "buy_meme_date": (ed - timedelta(days=cfg["meme_offset_days"])).isoformat(),
               "buy_fit_date": (ed - timedelta(days=buy_fit)).isoformat(),
               "buy_window_start": (ed - timedelta(days=max(lows))).isoformat(),
               "buy_window_end": (ed - timedelta(days=min(lows))).isoformat(),
               "actual_low_date": c["low_date"],
               "low_error_meme_days": (d(c["low_date"]) - (ed - timedelta(days=cfg["meme_offset_days"]))).days if c["low_date"] else "",
               "low_error_fit_days": (d(c["low_date"]) - (ed - timedelta(days=buy_fit))).days if c["low_date"] else "",
               }
        offsets.append(row)

    # ---- Phase lengths of complete cycles -> templates for projection ----
    def plen(row):
        return (row["end_date"] - row["start_date"]).days if row["start_date"] and row["end_date"] else None
    templ = {}
    for name in ["Floor", "Recovery"]:
        vals = [plen(p) for p in phases if p["phase"] == name and p["_complete"] and p["cycle"] >= 1 and plen(p)]
        templ[name] = round(statistics.median(vals)) if vals else None

    # ---- Fill statuses, projections for the live cycle ----
    for p in phases:
        cyc = by[p["cycle"]]
        live = cyc["status"] == "in_progress"
        s, e = p["start_date"], p["end_date"]
        if not live:
            p["status"] = "confirmed"
            continue
        name = p["phase"]
        if name == "Bull":
            p["status"] = "confirmed"
        elif name == "Bear":
            # The low is the lowest price so far; it is provisional until the next halving.
            p["status"] = "provisional"
        elif name == "Floor":
            if e is None:
                p["end_date"] = s + timedelta(days=templ["Floor"]) if s else None
                p["status"] = "projected"
            else:
                p["status"] = "provisional"
        elif name == "Recovery":
            if s is None:
                prev = [q for q in phases if q["cycle"] == p["cycle"] and q["phase"] == "Floor"][0]
                p["start_date"] = prev["end_date"]
            if p["end_date"] is None:
                p["end_date"] = p["start_date"] + timedelta(days=templ["Recovery"]) if p["start_date"] else None
                p["status"] = "projected" if s is None else "in_progress"
            else:
                p["status"] = "provisional"
        elif name == "Runway":
            if p["start_date"] is None:
                prev = [q for q in phases if q["cycle"] == p["cycle"] and q["phase"] == "Recovery"][0]
                p["start_date"] = prev["end_date"]
            p["status"] = "projected"

    out_phases = []
    for p in phases:
        s, e = p["start_date"], p["end_date"]
        sp = price_on(s) if s and s <= last_day else None
        ep = price_on(e) if e and e <= last_day else None
        # Bull ends at the top and Bear ends at the low: use the anchor price for those edges
        cyc = by[p["cycle"]]
        if p["phase"] == "Bull":
            ep = float(cyc["top_price"])
        if p["phase"] == "Bear":
            sp = float(cyc["top_price"]); ep = float(cyc["low_price"]) if cyc["low_price"] else ep
        if p["phase"] == "Floor":
            sp = float(cyc["low_price"]) if cyc["low_price"] else sp
        out_phases.append({
            "cycle": p["cycle"], "phase": p["phase"], "order": p["order"],
            "start_date": s.isoformat() if s else "", "end_date": e.isoformat() if e else "",
            "days": (e - s).days if s and e else "",
            "start_price": r2(sp), "end_price": r2(ep),
            "pct_change": r2((ep / sp - 1) * 100, 1) if sp and ep else "",
            "status": p["status"],
        })

    outdir = os.path.join(HERE, "derived")
    os.makedirs(outdir, exist_ok=True)

    def write(name, rows):
        with open(os.path.join(outdir, name), "w", newline="") as f:
            w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
            w.writeheader(); w.writerows(rows)

    write("cycles.csv", cycles)
    write("phases.csv", out_phases)
    write("offsets.csv", offsets)
    # Live cycle: where the in-progress phase stands right now
    live = {}
    for p in out_phases:
        if p["status"] == "in_progress" and p["start_date"]:
            seg = [q for q in prices if d(p["start_date"]) <= q["date"] <= last_day]
            pk = max(seg, key=lambda q: q["close"])
            live = {"cycle": p["cycle"], "phase": p["phase"], "phase_start": p["start_date"],
                    "running_peak_date": pk["date"].isoformat(), "running_peak_close": pk["close"],
                    "drawdown_from_peak_pct": round((closes[-1] / pk["close"] - 1) * 100, 1),
                    "phase_ends_if_drawdown_reaches_pct": -cfg["recovery_drawdown_pct"],
                    "projected_end_date": p["end_date"]}
    summary = {"generated_from": "btc_daily.csv", "last_price_date": last_day.isoformat(),
               "live_cycle_status": live,
               "last_close": closes[-1], "config": cfg, "offsets": offsets_summary,
               "projection_templates_days": {"Floor_median": templ["Floor"], "Recovery_median": templ["Recovery"],
                                             "cycles_used": "complete cycles 1-3"},
               "phase_names": {"Bull": "Bull market", "Bear": "Bear market", "Floor": "Accumulation (meme-2)",
                               "Recovery": "Expansion (meme-2)", "Runway": "Reaccumulation (meme-2)"}}
    with open(os.path.join(outdir, "summary.json"), "w") as f:
        json.dump(summary, f, indent=2, default=str)
    with open(os.path.join(outdir, "config.json"), "w") as f:
        json.dump(cfg, f, indent=2)
    print(json.dumps(offsets_summary, indent=2))


if __name__ == "__main__":
    main()
