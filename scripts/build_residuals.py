"""Precompute the SARIMA in-sample residual series as a model artifact.

The /nowcast/residuals endpoint used to refit SARIMAX on every request
(seconds of CPU per panel load). The series is deterministic, so it is built
once here and served from data/models/residuals.parquet. Re-run after any
retrain (models/train_models.py in the parent project).
"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import numpy as np
import pandas as pd
from statsmodels.tsa.statespace.sarimax import SARIMAX

from app.services.forecast import national_cpi

OUT = ROOT / "data" / "models" / "residuals.parquet"


def main() -> None:
    df = national_cpi()
    fit = SARIMAX(np.log(df["cpi"].to_numpy()), order=(1, 1, 1),
                  seasonal_order=(1, 1, 0, 12), enforce_stationarity=False,
                  enforce_invertibility=False).fit(disp=False)
    resid = np.asarray(fit.resid)[13:]
    dates = pd.to_datetime(df["date"].iloc[13:]).dt.strftime("%Y-%m-%d")
    out = pd.DataFrame({"date": dates, "residual": np.round(resid, 4)}).tail(120)
    out.to_parquet(OUT, index=False)
    print(f"wrote {OUT} ({len(out)} rows, {out['date'].iloc[0]}..{out['date'].iloc[-1]})")


if __name__ == "__main__":
    main()
