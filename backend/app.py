import io
import logging
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from flask import Flask, jsonify, render_template, request, send_file, send_from_directory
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
PLANET_DATA_PATH = PROJECT_ROOT / "data" / "preprocessed" / "preprocessed.csv"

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
missing_rank_columns = set(RANK_COLUMNS) - set(ranking_df.columns)
if missing_rank_columns:
    raise ValueError(
        f"Ranking file is missing required columns: {sorted(missing_rank_columns)}"
    )
if "pl_name" not in planet_df.columns:
    raise ValueError("Planet-level dataset is missing pl_name.")
if ranking_df["pl_name"].duplicated().any():
    raise ValueError("Ranking file contains duplicate planet names.")

ranking_df = ranking_df.sort_values("rank", kind="stable").reset_index(drop=True)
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
    if source_row is not None:
        record.update(source_row.to_dict())
    return records_without_nan(pd.DataFrame([record]))[0]


@app.get("/")
def index():
    return render_template("home.html", page="home", title="ExoHabitAI — Explore")


@app.get("/predictor")
def predictor_page():
    return render_template("predictor.html", page="predictor", title="Predictor")


@app.get("/rankings")
def rankings_page():
    return render_template("rankings.html", page="rankings", title="Rankings")


@app.get("/dashboard")
def dashboard_page():
    return render_template("dashboard.html", page="dashboard", title="Dashboard")


@app.get("/compare")
def compare_page():
    return render_template("compare.html", page="compare", title="Compare planets")


@app.get("/about")
def about_page():
    return render_template("about.html", page="about", title="About")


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
        sheet.append(RANK_COLUMNS)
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
    table_data = [RANK_COLUMNS]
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
