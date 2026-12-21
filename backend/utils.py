import math

import numpy as np
import pandas as pd


PREDICTION_FIELDS = (
    "st_teff",
    "st_rad",
    "st_mass",
    "st_met",
    "st_logg",
    "st_spectype",
    "pl_orbper",
    "pl_orbsmax",
    "pl_orbeccen",
    "sy_snum",
    "sy_pnum",
)

POSITIVE_LIMITS = {
    "st_teff": (2000, 50000),
    "st_rad": (0, 10000),
    "st_mass": (0, 10000),
    "pl_orbper": (0, 1_000_000_000),
    "pl_orbsmax": (0, 100_000_000),
}
SIGNED_LIMITS = {
    "st_met": (-20, 20),
    "st_logg": (-10, 10),
}
COUNT_FIELDS = {"sy_snum", "sy_pnum"}
MAX_SYSTEM_COUNT = 1000


def parse_prediction_payload(payload, feature_names):
    unknown_fields = sorted(set(payload) - set(PREDICTION_FIELDS))
    if unknown_fields:
        raise ValueError(f"Unsupported field: {unknown_fields[0]}.")

    values = {}
    for field in PREDICTION_FIELDS:
        raw_value = payload.get(field)
        if field == "st_spectype":
            if raw_value is not None and not isinstance(raw_value, str):
                raise ValueError("st_spectype must be text.")
            values[field] = (
                raw_value.strip() if raw_value and raw_value.strip() else np.nan
            )
            continue
        if raw_value is None:
            values[field] = np.nan
            continue
        if isinstance(raw_value, bool):
            raise ValueError(f"{field} must be numeric.")
        try:
            numeric_value = float(raw_value)
        except (TypeError, ValueError):
            raise ValueError(f"{field} must be numeric.") from None
        if not math.isfinite(numeric_value):
            raise ValueError(f"{field} must be finite.")

        if field in POSITIVE_LIMITS:
            minimum, maximum = POSITIVE_LIMITS[field]
            if field == "st_teff":
                if not minimum <= numeric_value <= maximum:
                    raise ValueError(f"{field} must be between 2000 and 50000 K.")
            elif numeric_value <= minimum:
                raise ValueError(f"{field} must be greater than {minimum}.")
            elif numeric_value > maximum:
                raise ValueError(f"{field} is outside the accepted range.")
        elif field in SIGNED_LIMITS:
            minimum, maximum = SIGNED_LIMITS[field]
            if not minimum <= numeric_value <= maximum:
                raise ValueError(
                    f"{field} must be between {minimum} and {maximum}."
                )
        elif field == "pl_orbeccen":
            if not 0 <= numeric_value < 1:
                raise ValueError("pl_orbeccen must be in the range [0, 1).")
        elif field in COUNT_FIELDS:
            if (
                numeric_value < 0
                or not numeric_value.is_integer()
                or numeric_value > MAX_SYSTEM_COUNT
            ):
                raise ValueError(
                    f"{field} must be an integer between 0 and {MAX_SYSTEM_COUNT}."
                )
        values[field] = numeric_value

    has_period = not pd.isna(values["pl_orbper"])
    has_axis = not pd.isna(values["pl_orbsmax"])
    if pd.isna(values["st_teff"]) or not (has_period or has_axis):
        raise ValueError(
            "Provide st_teff and at least one of pl_orbper or pl_orbsmax."
        )

    axis = values["pl_orbsmax"]
    if not has_axis and has_period and not pd.isna(values["st_mass"]):
        axis = (values["st_mass"] * (values["pl_orbper"] / 365.25) ** 2) ** (1 / 3)
        if not math.isfinite(axis) or axis > POSITIVE_LIMITS["pl_orbsmax"][1]:
            raise ValueError("pl_orbsmax derived from inputs is outside the accepted range.")

    feature_values = dict(values)
    feature_values["pl_orbsmax_used_au"] = axis
    row = {feature: feature_values.get(feature, np.nan) for feature in feature_names}
    return pd.DataFrame([row], columns=feature_names)


def json_success(message, data):
    return {"status": "success", "message": message, "data": data}


def json_error(message):
    return {"status": "error", "message": message, "data": {}}


def records_without_nan(frame):
    return frame.astype(object).where(pd.notna(frame), None).to_dict(orient="records")
