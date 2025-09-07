import sys
import json
from pathlib import Path

import pandas as pd


def read_table(file_path: str) -> pd.DataFrame:
    p = Path(file_path)
    ext = p.suffix.lower()
    if ext == ".csv":
        return pd.read_csv(file_path)
    if ext == ".xlsb":
        return pd.read_excel(file_path, engine="pyxlsb")
    if ext in (".xlsx", ".xlsm", ".xltx", ".xltm"):
        return pd.read_excel(file_path, engine="openpyxl")
    if ext in (".xls", ".xlt"):
        return pd.read_excel(file_path, engine="xlrd")
    return pd.read_excel(file_path)


def ensure_agg_schema(df: pd.DataFrame) -> pd.DataFrame:
    cols = ["Comodidades", "airbnb", "booking", "hotéis", "fotos"]
    for c in cols:
        if c not in df.columns:
            df[c] = ""
    # reorder
    return df[cols]


def parse_amenities(cell) -> list[str]:
    if cell is None or (isinstance(cell, float) and pd.isna(cell)):
        return []
    if isinstance(cell, list):
        return [str(x).strip() for x in cell if str(x).strip()]
    s = str(cell).strip()
    if not s:
        return []
    # try JSON array
    try:
        obj = json.loads(s)
        if isinstance(obj, list):
            return [str(x).strip() for x in obj if str(x).strip()]
    except Exception:
        pass
    # fallback: split by comma/semicolon
    parts = [x.strip() for x in s.replace(";", ",").split(",")]
    return [x for x in parts if x]


def has_photos(row: pd.Series) -> bool:
    candidates = [
        "photos", "fotos", "images", "imagens", "photos_count", "fotos_count", "images_count",
    ]
    for c in row.index:
        lc = str(c).lower()
        if lc in candidates:
            val = row[c]
            if isinstance(val, (list, tuple)):
                if len(val) > 0:
                    return True
            else:
                try:
                    n = int(val)
                    if n > 0:
                        return True
                except Exception:
                    s = str(val).strip()
                    if s:
                        # any non-empty string treated as having photos
                        return True
    return False


def main():
    if len(sys.argv) < 3:
        print(json.dumps({"error": "Uso: python build_comodidades_matrix.py <plataforma> <arquivo> [<out_dir>]"}, ensure_ascii=False))
        sys.exit(1)

    platform = sys.argv[1].lower()
    in_file = sys.argv[2]
    out_dir = Path(sys.argv[3]) if len(sys.argv) > 3 else Path.cwd() / "public" / "crawler" / "Robo_IA_Comodidades"
    out_dir.mkdir(parents=True, exist_ok=True)

    df = read_table(in_file)
    if df is None or df.empty:
        # still create empty aggregator file with header
        agg_path = out_dir / "Relatorio_Comodidades.xlsx"
        agg = pd.DataFrame(columns=["Comodidades", "airbnb", "booking", "hotéis", "fotos"])
        with pd.ExcelWriter(agg_path, engine="openpyxl") as w:
            agg.to_excel(w, index=False)
        print(json.dumps({"matrix_path": str(agg_path)}, ensure_ascii=False))
        return

    # find amenities column
    cols = {c.lower(): c for c in df.columns}
    amen_col = None
    for cand in ["amenities", "comodidades", "amenidades", "amenities_list"]:
        if cand in cols:
            amen_col = cols[cand]
            break

    # collect amenities
    amenities: set[str] = set()
    photos_flag = False
    for _, row in df.iterrows():
        if amen_col is not None:
            for a in parse_amenities(row[amen_col]):
                if a:
                    amenities.add(a)
        if not photos_flag:
            photos_flag = has_photos(row)

    # load existing aggregator if exists
    agg_path = out_dir / "Relatorio_Comodidades.xlsx"
    if agg_path.exists():
        agg = pd.read_excel(agg_path)
    else:
        agg = pd.DataFrame(columns=["Comodidades", "airbnb", "booking", "hotéis", "fotos"])

    agg = ensure_agg_schema(agg)

    # build/update rows
    plat_col = platform if platform != "hotels" else "hotéis"
    plat_col = "hotéis" if plat_col == "hoteis" else plat_col

    for a in sorted(amenities):
        # normalize display name: keep original case or title-case
        disp = a
        # find row index
        matches = agg.index[agg["Comodidades"].astype(str).str.lower() == disp.lower()].tolist()
        if matches:
            idx = matches[0]
            agg.loc[idx, plat_col] = "S"
            if photos_flag:
                agg.loc[idx, "fotos"] = "S"
        else:
            new = {"Comodidades": disp, "airbnb": "N", "booking": "N", "hotéis": "N", "fotos": "S" if photos_flag else "N"}
            new[plat_col] = "S"
            agg = pd.concat([agg, pd.DataFrame([new])], ignore_index=True)

    # default blanks to N
    for c in ["airbnb", "booking", "hotéis", "fotos"]:
        agg[c] = agg[c].fillna("N")

    # save
    with pd.ExcelWriter(agg_path, engine="openpyxl") as w:
        agg.to_excel(w, index=False)

    print(json.dumps({"matrix_path": str(agg_path)}, ensure_ascii=False))


if __name__ == "__main__":
    main()

