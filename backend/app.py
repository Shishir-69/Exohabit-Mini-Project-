import io
import json
import logging
import math
import re
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from flask import (
    Flask,
    jsonify,
    redirect,
    render_template,
    request,
    send_file,
    send_from_directory,
)
from werkzeug.exceptions import HTTPException
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from reportlab.lib import colors
from reportlab.lib.pagesizes import landscape, letter
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

if __package__:
    from .utils import (
        json_error,
        json_success,
        parse_prediction_payload,
        records_without_nan,
    )
else:
    from utils import (
        json_error,
        json_success,
        parse_prediction_payload,
        records_without_nan,
    )


PROJECT_ROOT = Path(__file__).resolve().parent.parent
FRONTEND_DIR = PROJECT_ROOT / "frontend"
MODEL_PATH = PROJECT_ROOT / "models" / "best_model.pkl"
RANKING_PATH = PROJECT_ROOT / "data" / "processed" / "habitability_ranked.csv"
LABELED_DATA_PATH = PROJECT_ROOT / "data" / "processed" / "exohabit_ml.csv"
UNLABELED_DATA_PATH = PROJECT_ROOT / "data" / "processed" / "unlabeled.csv"
PLANET_DATA_PATH = PROJECT_ROOT / "data" / "preprocessed" / "preprocessed.csv"
METRICS_PATH = PROJECT_ROOT / "reports" / "model_metrics.json"
RAW_DATA_DIR = PROJECT_ROOT / "data" / "raw"

app = Flask(
    __name__,
    static_folder=None,
    template_folder=str(FRONTEND_DIR / "pages"),
)
app.logger.setLevel(logging.INFO)

model = joblib.load(MODEL_PATH)
ranking_df = pd.read_csv(RANKING_PATH)
planet_df = pd.read_csv(PLANET_DATA_PATH)

RANK_COLUMNS = [
    "rank",
    "pl_name",
    "screening_score",
    "tier",
    "score_source",
]
EXPORT_COLUMNS = ["rank", "pl_name", "screening_index", "tier", "score_source"]
missing_rank_columns = set(RANK_COLUMNS) - set(ranking_df.columns)
if missing_rank_columns:
    raise ValueError(
        f"Ranking file is missing required columns: {sorted(missing_rank_columns)}"
    )
if "pl_name" not in planet_df.columns:
    raise ValueError("Planet-level dataset is missing pl_name.")
if ranking_df["pl_name"].duplicated().any():
    raise ValueError("Ranking file contains duplicate planet names.")

ranking_df = ranking_df.sort_values(
    ["screening_score", "pl_name"],
    ascending=[False, True],
    kind="stable",
).reset_index(drop=True)
MODEL_FEATURES = list(model.feature_names_in_)
POSITIVE_CLASS_INDEX = list(model.classes_).index(1)
planet_by_name = {
    str(row["pl_name"]).casefold(): row
    for _, row in planet_df.iterrows()
}


def _dashboard_payload():
    scores = pd.to_numeric(ranking_df["screening_score"], errors="coerce").dropna()
    histogram_counts, histogram_edges = np.histogram(scores, bins=20, range=(0, 1))
    tier_counts = ranking_df["tier"].value_counts().reindex([0, 1, 2], fill_value=0)
    source_summary = (
        ranking_df.groupby("score_source", dropna=False)["screening_score"]
        .agg(["mean", "count"])
        .reset_index()
    )

    sample_columns = [
        column
        for column in ("pl_name", "pl_orbsmax_used_au", "st_teff")
        if column in planet_df.columns
    ]
    scatter = ranking_df[["pl_name", "tier"]].merge(
        planet_df[sample_columns],
        on="pl_name",
        how="left",
        validate="one_to_one",
    )
    scatter = scatter.dropna(subset=["pl_orbsmax_used_au", "st_teff"])
    scatter = scatter.sample(min(1500, len(scatter)), random_state=42)

    estimator = model.steps[-1][1]
    feature_names = MODEL_FEATURES
    preprocessor = model.named_steps.get("preprocessor")
    if preprocessor is not None and hasattr(preprocessor, "get_feature_names_out"):
        feature_names = list(preprocessor.get_feature_names_out())
    importances = getattr(estimator, "feature_importances_", [])
    feature_importance = [
        {"feature": str(name).replace("num__", "").replace("cat__", ""), "importance": float(value)}
        for name, value in zip(feature_names, importances)
    ]
    feature_importance.sort(key=lambda item: item["importance"], reverse=True)

    tier_candidates = ranking_df.loc[ranking_df["tier"].isin([1, 2])]
    top_rank = ranking_df.iloc[0]
    return {
        "stats": {
            "planets_scored": int(len(ranking_df)),
            "tier_1_2_candidates": int(len(tier_candidates)),
            "top_ranked_planet": {
                "pl_name": str(top_rank["pl_name"]),
                "screening_score": float(top_rank["screening_score"]),
            },
        },
        "score_histogram": {
            "labels": [
                f"{histogram_edges[index]:.2f}–{histogram_edges[index + 1]:.2f}"
                for index in range(len(histogram_counts))
            ],
            "counts": histogram_counts.astype(int).tolist(),
        },
        "tier_counts": {
            str(tier): int(count) for tier, count in tier_counts.items()
        },
        "score_by_source": [
            {
                "source": str(row["score_source"]),
                "mean_score": float(row["mean"]),
                "count": int(row["count"]),
            }
            for _, row in source_summary.iterrows()
        ],
        "feature_importance": feature_importance[:20],
        "orbital_scatter": [
            {
                "pl_name": str(row["pl_name"]),
                "distance_au": float(row["pl_orbsmax_used_au"]),
                "st_teff": float(row["st_teff"]),
                "tier": int(row["tier"]),
            }
            for _, row in scatter.iterrows()
        ],
    }


DASHBOARD_DATA = _dashboard_payload()

CATALOG_TABLE_COLUMNS = [
    "pl_name",
    "hostname",
    "rank",
    "screening_score",
    "tier",
    "label_status",
    "discoverymethod",
    "pl_rade",
    "pl_bmasse",
    "pl_orbper",
    "equilibrium_temperature_k",
    "score_source",
]
SIZE_CLASS_BOUNDS = [(0, 1), (1, 2), (2, 4), (4, math.inf)]


def _size_class(radius):
    if pd.isna(radius) or radius <= 0:
        return "Unknown"
    for lower, upper in SIZE_CLASS_BOUNDS:
        if lower <= radius < upper:
            if math.isinf(upper):
                return "4+ Earth radii"
            return f"{lower:g}–{upper:g} Earth radii"
    return "Unknown"


def _label_status(tier, score_source):
    if score_source == "final_model":
        return "Unlabeled (missing data)"
    if tier == 0:
        return "Not in range"
    return f"Tier {tier}"


def _distribution(series, bins=20, logarithmic=False):
    values = pd.to_numeric(series, errors="coerce").to_numpy(dtype=float)
    values = values[np.isfinite(values)]
    if logarithmic:
        values = values[values > 0]
    if not len(values):
        return {"labels": [], "counts": []}
    minimum = float(values.min())
    maximum = float(values.max())
    if minimum == maximum:
        maximum = minimum * 1.01 if logarithmic else minimum + 1
    edges = (
        np.logspace(np.log10(minimum), np.log10(maximum), bins + 1)
        if logarithmic
        else np.linspace(minimum, maximum, bins + 1)
    )
    counts, edges = np.histogram(values, bins=edges)
    return {
        "labels": [
            f"{edges[index]:.3g}–{edges[index + 1]:.3g}"
            for index in range(len(counts))
        ],
        "counts": counts.astype(int).tolist(),
    }


catalog_df = planet_df.merge(
    ranking_df[RANK_COLUMNS], on="pl_name", how="left", validate="one_to_one"
)
catalog_df["label_status"] = [
    _label_status(int(tier), str(source))
    for tier, source in zip(catalog_df["tier"], catalog_df["score_source"])
]
catalog_df["radius_earth"] = pd.to_numeric(
    catalog_df["pl_rade_for_label"], errors="coerce"
).fillna(pd.to_numeric(catalog_df["planet_radius_earth"], errors="coerce"))
catalog_df["radius_is_derived"] = (
    catalog_df["pl_rade_is_derived"].fillna(False).astype(bool)
)
catalog_df["_size_class"] = catalog_df["radius_earth"].map(_size_class)
catalog_df["insolation_earth"] = pd.to_numeric(
    catalog_df["insol_for_label"], errors="coerce"
)
catalog_df["insolation_is_derived"] = (
    catalog_df["pl_insol_is_derived"].fillna(False).astype(bool)
)
catalog_df["temperature_is_derived"] = (
    catalog_df["pl_eqt_is_derived"].fillna(False).astype(bool)
)
catalog_df["equilibrium_temperature_k"] = pd.to_numeric(
    catalog_df["equilibrium_temperature_k"], errors="coerce"
)
CATALOG_SUMMARY = {
    "planets": int(len(planet_df)),
    "host_stars": int(planet_df["hostname"].nunique()),
    "available_features": int(len(MODEL_FEATURES)),
    "missing_value_percent": float(
        planet_df[MODEL_FEATURES].isna().to_numpy().mean() * 100
    ),
}
CATALOG_FILTERS = {
    "discovery_methods": sorted(
        planet_df["discoverymethod"].dropna().astype(str).unique().tolist()
    ),
    "size_classes": [
        "0–1 Earth radii",
        "1–2 Earth radii",
        "2–4 Earth radii",
        "4+ Earth radii",
        "Unknown",
    ],
    "temperature_bounds": {
        "minimum": float(catalog_df["equilibrium_temperature_k"].min()),
        "maximum": float(catalog_df["equilibrium_temperature_k"].max()),
    },
}
CATALOG_LABEL_STATUS_COUNTS = {
    status: int(catalog_df["label_status"].eq(status).sum())
    for status in (
        "Tier 2",
        "Tier 1",
        "Not in range",
        "Unlabeled (missing data)",
    )
}
CATALOG_DISTRIBUTIONS = {
    "pl_rade": _distribution(catalog_df["radius_earth"], logarithmic=True),
    "pl_bmasse": _distribution(catalog_df["pl_bmasse"], logarithmic=True),
    "pl_orbper": _distribution(catalog_df["pl_orbper"], logarithmic=True),
    "equilibrium_temperature_k": _distribution(
        catalog_df["equilibrium_temperature_k"]
    ),
}
SCATTER_COLUMNS = [
    "pl_name",
    "rank",
    "tier",
    "screening_score",
    "label_status",
    "radius_earth",
    "radius_is_derived",
    "insolation_earth",
    "insolation_is_derived",
]
catalog_scatter = catalog_df[SCATTER_COLUMNS].dropna(
    subset=["radius_earth", "insolation_earth"]
)
catalog_scatter = catalog_scatter.loc[
    catalog_scatter["radius_earth"].gt(0)
    & catalog_scatter["insolation_earth"].gt(0)
]
CATALOG_SCATTER = [
    {
        "name": str(row["pl_name"]),
        "rank": int(row["rank"]),
        "tier": int(row["tier"]),
        "screening_index": float(row["screening_score"]),
        "label_status": str(row["label_status"]),
        "radius_earth": float(row["radius_earth"]),
        "radius_is_derived": bool(row["radius_is_derived"]),
        "insolation_earth": float(row["insolation_earth"]),
        "insolation_is_derived": bool(row["insolation_is_derived"]),
    }
    for row in catalog_scatter.to_dict(orient="records")
]

_labeled_labels = pd.read_csv(
    LABELED_DATA_PATH, usecols=["habitable_binary"]
)["habitable_binary"]
_unlabeled_names = pd.read_csv(UNLABELED_DATA_PATH, usecols=["pl_name"])
_raw_exports = sorted(RAW_DATA_DIR.glob("PS_*.csv"))
_raw_export = _raw_exports[-1] if _raw_exports else None
_export_date_match = (
    re.search(r"PS_(\d{4})\.(\d{2})\.(\d{2})_", _raw_export.name)
    if _raw_export
    else None
)
HOME_SUMMARY = {
    "catalog_planets": int(len(ranking_df)),
    "labeled_planets": int(len(_labeled_labels)),
    "positive_labels": int(
        pd.to_numeric(_labeled_labels, errors="coerce").eq(1).sum()
    ),
    "tier_2_candidates": int(ranking_df["tier"].eq(2).sum()),
    "tier_1_candidates": int(ranking_df["tier"].eq(1).sum()),
    "unlabeled_missing_data": int(len(_unlabeled_names)),
    "archive_export_date": (
        "-".join(_export_date_match.groups()) if _export_date_match else None
    ),
    "archive_export_filename": _raw_export.name if _raw_export else None,
}
try:
    with METRICS_PATH.open(encoding="utf-8") as metrics_file:
        MODEL_METRICS = json.load(metrics_file)
except FileNotFoundError:
    MODEL_METRICS = None
    app.logger.warning("Model metrics file is not available: %s", METRICS_PATH)
except json.JSONDecodeError:
    MODEL_METRICS = None
    app.logger.exception("Model metrics file contains invalid JSON: %s", METRICS_PATH)


def _error(message, status):
    return jsonify(json_error(message)), status


def _parse_integer(value, name, default, minimum, maximum=None):
    if value is None:
        return default, None
    try:
        if isinstance(value, bool):
            raise ValueError
        parsed = int(value)
        if str(parsed) != str(value).strip():
            raise ValueError
    except (TypeError, ValueError):
        return None, f"{name} must be an integer."
    if parsed < minimum:
        return None, f"{name} must be at least {minimum}."
    if maximum is not None and parsed > maximum:
        return None, f"{name} must be no greater than {maximum}."
    return parsed, None


def _planet_data(name):
    match = ranking_df.loc[
        ranking_df["pl_name"].astype(str).str.casefold().eq(name.strip().casefold())
    ]
    if match.empty:
        return None
    ranking = match.iloc[0]
    source_row = planet_by_name.get(str(ranking["pl_name"]).casefold())
    record = {column: ranking[column] for column in RANK_COLUMNS}
    record["label_status"] = _label_status(
        int(ranking["tier"]), str(ranking["score_source"])
    )
    if source_row is not None:
        record.update(source_row.to_dict())
    return records_without_nan(pd.DataFrame([record]))[0]


@app.get("/healthz")
def healthz():
    return jsonify({"status": "ok"})


@app.get("/")
def index():
    return render_template("home.html", page="home", title="Home")


@app.get("/predictor")
def predictor_page():
    return render_template("predictor.html", page="predictor", title="Predictor")


@app.get("/rankings")
def rankings_page():
    query = request.query_string.decode("utf-8")
    return redirect(f"/explore?{query}" if query else "/explore")


@app.get("/explorer")
def legacy_explorer_page():
    query = request.query_string.decode("utf-8")
    return redirect(f"/explore?{query}" if query else "/explore")


@app.get("/explore")
def explorer_page():
    return render_template(
        "rankings.html", page="explore", title="Explore catalog"
    )


@app.get("/dashboard")
def dashboard_page():
    return redirect("/insights#catalog")


@app.get("/compare")
def compare_page():
    query = request.query_string.decode("utf-8")
    return redirect(f"/explore?{query}#compare-tray" if query else "/explore#compare-tray")


@app.get("/about")
def about_page():
    return render_template("about.html", page="about", title="About")


@app.get("/insights")
def insights_page():
    return render_template(
        "insights.html", page="insights", title="Insights"
    )


@app.get("/model-insights")
def legacy_model_insights_page():
    return redirect("/insights#model")


@app.get("/css/<path:filename>")
def frontend_css(filename):
    return send_from_directory(FRONTEND_DIR / "css", filename)


@app.get("/js/<path:filename>")
def frontend_js(filename):
    return send_from_directory(FRONTEND_DIR / "js", filename)


@app.get("/planet/<path:name>")
def planet_page(name):
    if _planet_data(name) is None:
        return render_template("404.html", page="", title="Planet not found"), 404
    return render_template("planet.html", page="planet", title=name, planet_name=name)


@app.get("/planet-data/<path:name>")
def planet_data(name):
    data = _planet_data(name)
    if data is None:
        return _error(f"Planet '{name}' was not found.", 404)
    data["score_distribution"] = DASHBOARD_DATA["score_histogram"]
    return jsonify(json_success("Planet loaded.", data))


@app.get("/api/dashboard-data")
def dashboard_data():
    return jsonify(DASHBOARD_DATA)


@app.get("/api/home-summary")
def home_summary():
    return jsonify(HOME_SUMMARY)


@app.get("/api/dashboard-summary")
def dashboard_summary():
    return jsonify(
        {
            "summary": CATALOG_SUMMARY,
            "filters": CATALOG_FILTERS,
            "distributions": CATALOG_DISTRIBUTIONS,
            "tier_counts": DASHBOARD_DATA["tier_counts"],
            "label_status_counts": CATALOG_LABEL_STATUS_COUNTS,
            "score_histogram": DASHBOARD_DATA["score_histogram"],
        }
    )


@app.get("/api/catalog-scatter")
def catalog_scatter_data():
    return jsonify(
        {
            "points": CATALOG_SCATTER,
            "plotted_planets": len(CATALOG_SCATTER),
            "total_planets": len(planet_df),
            "label_band": {
                "radius_min_earth": 0.5,
                "radius_max_earth": 2.0,
                "insolation_min_earth": 0.2,
                "insolation_max_earth": 1.8,
            },
            "earth": {"radius_earth": 1.0, "insolation_earth": 1.0},
        }
    )


@app.get("/api/explorer-planets")
def explorer_planets():
    query = request.args.get("q", "").strip()
    label_status = request.args.get("label_status", "").strip()
    score_source = request.args.get("score_source", "").strip()
    discovery_method = request.args.get("discovery_method", "").strip()
    size_class = request.args.get("size_class", "").strip()
    tier_value = request.args.get("tier", "").strip()
    sort_by = request.args.get("sort", "screening_score")
    direction = request.args.get("direction", "desc")
    limit, error = _parse_integer(request.args.get("n"), "n", 25, 1, 200)
    if error:
        return _error(error, 400)
    offset, error = _parse_integer(request.args.get("offset"), "offset", 0, 0)
    if error:
        return _error(error, 400)
    sort_fields = {
        "rank",
        "pl_name",
        "hostname",
        "screening_score",
        "tier",
        "label_status",
        "discoverymethod",
        "radius_earth",
        "pl_orbper",
        "insolation_earth",
        "equilibrium_temperature_k",
        "st_teff",
    }
    if sort_by not in sort_fields:
        return _error("sort must be a supported catalog column.", 400)
    if direction not in {"asc", "desc"}:
        return _error("direction must be asc or desc.", 400)
    if label_status and label_status not in {
        "Tier 1",
        "Tier 2",
        "Not in range",
        "Unlabeled (missing data)",
    }:
        return _error("Unknown label status.", 400)
    if score_source and score_source not in {"out_of_fold", "final_model"}:
        return _error("Unknown score source.", 400)
    if discovery_method and discovery_method not in CATALOG_FILTERS["discovery_methods"]:
        return _error("Unknown discovery method.", 400)
    if size_class and size_class not in CATALOG_FILTERS["size_classes"]:
        return _error("Unknown size class.", 400)
    if tier_value and tier_value not in {"top", "0", "1", "2"}:
        return _error("tier must be top, 0, 1, or 2.", 400)

    filtered = catalog_df
    if query:
        filtered = filtered.loc[
            filtered["pl_name"].astype(str).str.contains(
                query, case=False, regex=False, na=False
            )
            | filtered["hostname"].astype(str).str.contains(
                query, case=False, regex=False, na=False
            )
        ]
    if label_status:
        filtered = filtered.loc[filtered["label_status"].eq(label_status)]
    if score_source:
        filtered = filtered.loc[filtered["score_source"].eq(score_source)]
    if discovery_method:
        filtered = filtered.loc[filtered["discoverymethod"].eq(discovery_method)]
    if size_class:
        filtered = filtered.loc[filtered["_size_class"].eq(size_class)]
    if tier_value == "top":
        filtered = filtered.loc[filtered["tier"].isin([1, 2])]
    elif tier_value:
        filtered = filtered.loc[filtered["tier"].eq(int(tier_value))]
        if tier_value == "0":
            filtered = filtered.loc[
                filtered["label_status"].eq("Not in range")
            ]

    temperature_min = request.args.get("temperature_min")
    temperature_max = request.args.get("temperature_max")
    parsed_temperatures = []
    for name, raw_value in (
        ("temperature_min", temperature_min),
        ("temperature_max", temperature_max),
    ):
        if raw_value is None or not raw_value.strip():
            parsed_temperatures.append(None)
            continue
        try:
            parsed = float(raw_value)
        except ValueError:
            return _error(f"{name} must be numeric.", 400)
        if not math.isfinite(parsed):
            return _error(f"{name} must be finite.", 400)
        parsed_temperatures.append(parsed)
    minimum_temperature, maximum_temperature = parsed_temperatures
    if (
        minimum_temperature is not None
        and maximum_temperature is not None
        and minimum_temperature > maximum_temperature
    ):
        return _error("temperature_min must not exceed temperature_max.", 400)
    if minimum_temperature is not None:
        filtered = filtered.loc[
            filtered["equilibrium_temperature_k"].ge(minimum_temperature)
        ]
    if maximum_temperature is not None:
        filtered = filtered.loc[
            filtered["equilibrium_temperature_k"].le(maximum_temperature)
        ]

    total = int(len(filtered))
    ascending = direction == "asc"
    if sort_by == "screening_score":
        ordered = filtered.sort_values(
            ["screening_score", "pl_name"],
            ascending=[ascending, True],
            kind="stable",
            na_position="last",
        )
    else:
        ordered = filtered.sort_values(
            [sort_by, "pl_name"],
            ascending=[ascending, True],
            kind="stable",
            na_position="last",
        )
    columns = [
        "pl_name",
        "hostname",
        "rank",
        "screening_score",
        "tier",
        "label_status",
        "score_source",
        "discoverymethod",
        "radius_earth",
        "radius_is_derived",
        "pl_orbper",
        "insolation_earth",
        "insolation_is_derived",
        "equilibrium_temperature_k",
        "temperature_is_derived",
        "st_teff",
    ]
    rows = ordered.iloc[offset : offset + limit][columns]
    return jsonify(
        {
            "rows": records_without_nan(rows),
            "total": total,
            "offset": offset,
            "limit": limit,
        }
    )


@app.get("/api/dashboard-planets")
def dashboard_planets():
    query = request.args.get("q", "").strip()
    discovery_method = request.args.get("discovery_method", "").strip()
    size_class = request.args.get("size_class", "").strip()
    tier_value = request.args.get("tier")
    temperature_min = request.args.get("temperature_min")
    temperature_max = request.args.get("temperature_max")
    sort_by = request.args.get("sort", "rank")
    direction = request.args.get("direction", "asc")
    limit, error = _parse_integer(request.args.get("n"), "n", 25, 1, 100)
    if error:
        return _error(error, 400)
    offset, error = _parse_integer(request.args.get("offset"), "offset", 0, 0)
    if error:
        return _error(error, 400)
    if sort_by not in CATALOG_TABLE_COLUMNS:
        return _error("sort must be a supported catalog column.", 400)
    if direction not in {"asc", "desc"}:
        return _error("direction must be asc or desc.", 400)
    if discovery_method and discovery_method not in CATALOG_FILTERS["discovery_methods"]:
        return _error("Unknown discovery method.", 400)
    if size_class and size_class not in CATALOG_FILTERS["size_classes"]:
        return _error("Unknown size class.", 400)

    filtered = catalog_df
    if query:
        filtered = filtered.loc[
            filtered["pl_name"].astype(str).str.contains(
                query, case=False, regex=False, na=False
            )
            | filtered["hostname"].astype(str).str.contains(
                query, case=False, regex=False, na=False
            )
        ]
    if discovery_method:
        filtered = filtered.loc[filtered["discoverymethod"].eq(discovery_method)]
    if size_class:
        filtered = filtered.loc[filtered["_size_class"].eq(size_class)]
    if tier_value is not None and tier_value.strip():
        tier, error = _parse_integer(tier_value, "tier", None, 0, 2)
        if error:
            return _error("tier must be 0, 1, or 2.", 400)
        filtered = filtered.loc[filtered["tier"].eq(tier)]

    parsed_temperatures = []
    for name, raw_value in (
        ("temperature_min", temperature_min),
        ("temperature_max", temperature_max),
    ):
        if raw_value is None or not raw_value.strip():
            parsed_temperatures.append(None)
            continue
        try:
            parsed = float(raw_value)
        except ValueError:
            return _error(f"{name} must be numeric.", 400)
        if not math.isfinite(parsed):
            return _error(f"{name} must be finite.", 400)
        parsed_temperatures.append(parsed)
    minimum_temperature, maximum_temperature = parsed_temperatures
    if (
        minimum_temperature is not None
        and maximum_temperature is not None
        and minimum_temperature > maximum_temperature
    ):
        return _error("temperature_min must not exceed temperature_max.", 400)
    if minimum_temperature is not None:
        filtered = filtered.loc[
            filtered["equilibrium_temperature_k"].ge(minimum_temperature)
        ]
    if maximum_temperature is not None:
        filtered = filtered.loc[
            filtered["equilibrium_temperature_k"].le(maximum_temperature)
        ]

    total = int(len(filtered))
    ordered = filtered.sort_values(
        sort_by,
        ascending=direction == "asc",
        kind="stable",
        na_position="last",
    )
    rows = ordered.iloc[offset : offset + limit][CATALOG_TABLE_COLUMNS]
    return jsonify(
        {
            "rows": records_without_nan(rows),
            "total": total,
            "offset": offset,
            "limit": limit,
        }
    )


@app.get("/api/model-metrics")
def model_metrics():
    if MODEL_METRICS is None:
        return _error("Saved model metrics are unavailable.", 503)
    return jsonify(MODEL_METRICS)


@app.get("/export/top")
def export_top():
    count, error = _parse_integer(request.args.get("n"), "n", 50, 1, 200)
    if error:
        return _error(error, 400)
    export_format = request.args.get("format", "").lower()
    if export_format not in {"xlsx", "pdf"}:
        return _error("format must be xlsx or pdf.", 400)

    rows = ranking_df.head(count)[RANK_COLUMNS]
    if export_format == "xlsx":
        workbook = Workbook()
        sheet = workbook.active
        sheet.title = "Top candidates"
        sheet.append(EXPORT_COLUMNS)
        for cell in sheet[1]:
            cell.font = Font(color="FFFFFF", bold=True)
            cell.fill = PatternFill("solid", fgColor="173B4A")
        for row in rows.itertuples(index=False, name=None):
            sheet.append(list(row))
        for column_cells in sheet.columns:
            width = max(len(str(cell.value or "")) for cell in column_cells) + 2
            sheet.column_dimensions[column_cells[0].column_letter].width = min(width, 32)
        output = io.BytesIO()
        workbook.save(output)
        output.seek(0)
        return send_file(
            output,
            mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            as_attachment=True,
            download_name=f"exohabit-top-{count}.xlsx",
        )

    output = io.BytesIO()
    document = SimpleDocTemplate(
        output,
        pagesize=landscape(letter),
        title=f"ExoHabitAI top {count}",
    )
    table_data = [EXPORT_COLUMNS]
    table_data.extend(
        [
            str(value) if column == "pl_name" or column == "score_source" else value
            for column, value in zip(RANK_COLUMNS, row)
        ]
        for row in rows.itertuples(index=False, name=None)
    )
    table = Table(table_data, repeatRows=1)
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#173B4A")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("GRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#AAB8C2")),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#EAF0F2")]),
                ("PADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    document.build(
        [
            Paragraph(f"ExoHabitAI — Top {count} ranked planets", getSampleStyleSheet()["Title"]),
            Spacer(1, 12),
            table,
        ]
    )
    output.seek(0)
    return send_file(
        output,
        mimetype="application/pdf",
        as_attachment=True,
        download_name=f"exohabit-top-{count}.pdf",
    )


@app.post("/predict")
def predict():
    if not request.is_json:
        return _error("Content-Type must be application/json.", 400)
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict) or not payload:
        return _error("Request body must be a non-empty JSON object.", 400)
    try:
        features = parse_prediction_payload(payload, MODEL_FEATURES)
    except ValueError as exc:
        return _error(str(exc), 400)

    try:
        probabilities = model.predict_proba(features)[0]
        score = float(probabilities[POSITIVE_CLASS_INDEX])
        predicted_class = int(model.predict(features)[0])
    except Exception:
        app.logger.exception("Prediction failed.")
        return _error("Prediction failed due to a model error.", 500)

    prediction = (
        "Potentially Habitable" if predicted_class == 1 else "Not Habitable"
    )
    confidence = min(1.0, abs(score - 0.5) * 2)
    data = {
        "prediction": prediction,
        "predicted_class": predicted_class,
        "habitability_score": score,
        "confidence": confidence,
        "disclaimer": (
            "Uncalibrated screening score from a heuristic label; "
            "not verified habitability."
        ),
    }
    return jsonify(json_success("Prediction completed.", data))


@app.route("/rank", methods=["GET", "POST"])
def rank():
    if request.method == "GET":
        params = request.args
    else:
        if not request.is_json:
            return _error("Content-Type must be application/json.", 400)
        params = request.get_json(silent=True)
        if not isinstance(params, dict) or not params:
            return _error("Request body must be a non-empty JSON object.", 400)
        unknown = set(params) - {"n", "offset", "tier", "q"}
        if unknown:
            return _error(f"Unsupported field: {sorted(unknown)[0]}.", 400)

    n, error = _parse_integer(params.get("n"), "n", 20, 1, 200)
    if error:
        return _error(error, 400)
    offset, error = _parse_integer(params.get("offset"), "offset", 0, 0)
    if error:
        return _error(error, 400)

    tier = params.get("tier")
    if tier is not None and str(tier).strip():
        tier, error = _parse_integer(tier, "tier", None, 0, 2)
        if error:
            return _error("tier must be 0, 1, or 2.", 400)
    else:
        tier = None

    query = params.get("q", "")
    if not isinstance(query, str):
        return _error("q must be text.", 400)

    filtered = ranking_df
    if tier is not None:
        filtered = filtered.loc[filtered["tier"].eq(tier)]
    query = query.strip()
    if query:
        filtered = filtered.loc[
            filtered["pl_name"].astype(str).str.contains(
                query, case=False, regex=False, na=False
            )
        ]

    total = int(len(filtered))
    page = filtered.iloc[offset : offset + n][RANK_COLUMNS]
    data = {
        "rankings": records_without_nan(page),
        "total": total,
    }
    return jsonify(json_success("Rankings loaded.", data))


@app.errorhandler(404)
def not_found(_error):
    if request.path.startswith(("/api/", "/planet-data/", "/export/")) or request.path in {
        "/predict",
        "/rank",
    }:
        return jsonify(json_error("Endpoint not found.")), 404
    return render_template("404.html", page="", title="Page not found"), 404


@app.errorhandler(Exception)
def handle_unexpected_error(error):
    if isinstance(error, HTTPException):
        return jsonify(json_error(error.description)), error.code
    app.logger.exception("Unhandled server error.", exc_info=error)
    return _error("Internal server error.", 500)


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=False)
