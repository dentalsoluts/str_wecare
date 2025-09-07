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
    # fallback
    return pd.read_excel(file_path)


def infer_success_rate(df: pd.DataFrame) -> float:
    if df is None or df.empty:
        return 0.0
    cols = [c.lower() for c in df.columns]
    candidates = [
        "status",
        "success",
        "sucesso",
        "ok",
        "found",
        "availability",
        "disponibilidade",
    ]
    for cand in candidates:
        if cand in cols:
            series = df[df.columns[cols.index(cand)]]
            # considera sucesso valores truthy / palavras comuns
            def is_success(v):
                if pd.isna(v):
                    return False
                s = str(v).strip().lower()
                return s in ("1", "true", "ok", "success", "sucesso", "yes", "sim", "disponível", "disponivel")

            total = len(series)
            succ = int(series.map(is_success).sum())
            return round((succ / total) * 100, 2) if total else 0.0
    return 100.0  # sem coluna de status, assume 100% como fallback


def to_records(df: pd.DataFrame, limit: int = 2000):
    if df is None or df.empty:
        return []
    safe = df.fillna("")
    return safe.head(limit).to_dict(orient="records")


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"error": "Uso: python analyze_tabular.py <arquivo>"}, ensure_ascii=False))
        sys.exit(1)
    file_path = sys.argv[1]
    try:
        df = read_table(file_path)
        total = int(len(df)) if df is not None else 0
        success_rate = infer_success_rate(df)
        results = to_records(df)
        summary = {
            "total_records": total,
            "processed_records": total,
            "success_rate": success_rate,
        }
        # infer fields for compatibility
        summary["hotels_found"] = total
        summary["properties_found"] = total

        print(json.dumps({ **summary, "results": results }, ensure_ascii=False))
    except Exception as e:
        print(json.dumps({"error": f"Falha ao analisar arquivo: {e}"}, ensure_ascii=False))
        sys.exit(0)


if __name__ == "__main__":
    main()

