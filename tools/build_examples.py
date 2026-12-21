import json
from pathlib import Path

import pandas as pd


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "data" / "preprocessed" / "preprocessed.csv"
OUTPUT = ROOT / "frontend" / "js" / "examples.js"

EXAMPLE_SPECS = [
    ("TRAPPIST-1 e", "Potentially habitable", "Rocky, temperate"),
    ("TRAPPIST-1 f", "Potentially habitable", "Rocky, cool"),
    ("TRAPPIST-1 g", "Potentially habitable", "Rocky, temperate"),
    ("Kepler-186 f", "Potentially habitable", "Earth-sized, temperate"),
    ("Kepler-442 b", "Potentially habitable", "Rocky, temperate"),
    ("Kepler-1649 c", "Potentially habitable", "Rocky, temperate"),
    ("Teegarden's Star c", "Potentially habitable", "Nearby, temperate"),
    ("Proxima Cen b", "Potentially habitable", "Nearby, rocky candidate"),
    ("TOI-715 b", "Potentially habitable", "Super-Earth candidate"),
    ("LHS 1140 b", "Potentially habitable", "Dense super-Earth"),
    ("TOI-700 d", "Potentially habitable", "Earth-sized candidate"),
    ("Earth analogue", "Potentially habitable", "Sun-like reference"),
    ("TRAPPIST-1 d", "Cool or borderline", "Rocky, inner orbit"),
    ("TRAPPIST-1 h", "Cool or borderline", "Rocky, outer orbit"),
    ("K2-18 b", "Cool or borderline", "Temperate, sub-Neptune"),
    ("Kepler-22 b", "Cool or borderline", "Temperate, larger radius"),
    ("55 Cnc e", "Not habitable (hot or giant)", "Ultra-hot super-Earth"),
    ("HD 209458 b", "Not habitable (hot or giant)", "Hot Jupiter"),
    ("51 Peg b", "Not habitable (hot or giant)", "Hot Jupiter"),
]

INPUT_COLUMNS = (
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


def json_value(value):
    if pd.isna(value):
        return None
    if hasattr(value, "item"):
        value = value.item()
    if isinstance(value, float) and value.is_integer():
        return int(value)
    return value


def main():
    frame = pd.read_csv(SOURCE)
    planets = frame.loc[frame["default_flag"].eq(1)].copy()
    by_name = {
        str(row["pl_name"]).casefold(): row
        for _, row in planets.iterrows()
    }

    examples = []
    for name, group, tag in EXAMPLE_SPECS:
        if name == "Earth analogue":
            inputs = {
                "st_teff": 5772,
                "st_rad": 1,
                "st_mass": 1,
                "pl_orbper": 365.25,
                "pl_orbsmax": 1,
                "sy_snum": 1,
                "sy_pnum": 1,
            }
        else:
            row = by_name.get(name.casefold())
            if row is None:
                continue
            inputs = {}
            for column in INPUT_COLUMNS:
                source_column = column
                if column == "pl_orbsmax" and pd.isna(row.get(column)):
                    source_column = "pl_orbsmax_used_au"
                if source_column not in row.index:
                    continue
                value = json_value(row[source_column])
                if value is not None:
                    inputs[column] = value

        examples.append(
            {
                "name": name,
                "group": group,
                "tag": tag,
                "inputs": inputs,
            }
        )

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(
        "window.EXOHABIT_EXAMPLES = "
        + json.dumps(examples, ensure_ascii=True, indent=2)
        + ";\n",
        encoding="utf-8",
    )
    print(f"Wrote {len(examples)} examples to {OUTPUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
