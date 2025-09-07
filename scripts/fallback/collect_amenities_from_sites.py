import sys
import json
from pathlib import Path
from typing import List, Dict

import requests
from bs4 import BeautifulSoup
import pandas as pd


def read_sites(sites_path: Path) -> List[str]:
    if not sites_path.exists():
        return []
    urls = []
    for line in sites_path.read_text(encoding="utf-8", errors="ignore").splitlines():
        s = line.strip()
        if not s:
            continue
        if not (s.startswith("http://") or s.startswith("https://")):
            if "://" not in s:
                s = "https://" + s
        urls.append(s)
    return urls


def fetch(url: str) -> str:
    try:
        headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
            "Accept-Language": "pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7",
        }
        r = requests.get(url, headers=headers, timeout=25)
        r.raise_for_status()
        return r.text
    except Exception:
        return ""


def extract_amenities(html: str) -> List[str]:
    if not html:
        return []
    soup = BeautifulSoup(html, "html.parser")
    amens: List[str] = []

    section_titles = [
        "comodidades",
        "amenidades",
        "amenities",
        "instalações",
        "instalacoes",
        "facilidades",
        "facilities",
        "o que esse lugar oferece",
    ]

    # Heurística 1: listas próximas a títulos de seção
    for hdr in soup.find_all(["h1", "h2", "h3", "h4", "h5", "h6", "strong", "b"]):
        title = (hdr.get_text(" ") or "").strip().lower()
        if any(k in title for k in section_titles):
            parent = hdr.parent
            if parent:
                for lst in parent.find_all(["ul", "ol"]):
                    for li in lst.find_all("li"):
                        t = (li.get_text(" ") or "").strip()
                        if t:
                            amens.append(t)

    # Heurística 2: palavras-chave comuns no texto inteiro (bullet-like)
    texts = soup.get_text("\n")
    for raw in texts.splitlines():
        line = raw.strip()
        low = line.lower()
        if not line:
            continue
        if any(w in low for w in ["wifi", "cozinha", "ar condicionado", "garagem", "piscina", "academia", "estacionamento", "aquecimento", "fogão", "fogao", "forno", "lavadora", "secadora", "mesa", "cafeteira", "micro-ondas", "microondas", "secador", "varanda", "vista", "spa", "banheira", "berço", "berco", "churrasqueira", "tv", "frigobar"]):
            amens.append(line.strip("•- ").strip())

    # normaliza
    norm: List[str] = []
    seen = set()
    for a in amens:
        s = " ".join(a.split())
        if not s:
            continue
        if len(s) > 120:
            s = s[:120]
        key = s.lower()
        if key not in seen:
            seen.add(key)
            norm.append(s)
    return norm[:50]


def count_images(html: str) -> int:
    if not html:
        return 0
    soup = BeautifulSoup(html, "html.parser")
    return len(soup.find_all("img"))


def main():
    if len(sys.argv) < 4:
        print(json.dumps({"error": "Uso: python collect_amenities_from_sites.py <plataforma> <sites_txt> <out_excel>"}, ensure_ascii=False))
        sys.exit(1)

    platform = sys.argv[1].lower()
    sites_path = Path(sys.argv[2])
    out_xlsx = Path(sys.argv[3])
    out_xlsx.parent.mkdir(parents=True, exist_ok=True)

    urls = read_sites(sites_path)
    rows: List[Dict] = []
    for url in urls[:100]:
        html = fetch(url)
        amens = extract_amenities(html)
        photos_n = count_images(html)
        rows.append({
            "listing_url": url,
            "amenities": amens,
            "photos_count": photos_n,
        })

    df = pd.DataFrame(rows)
    with pd.ExcelWriter(out_xlsx, engine="openpyxl") as w:
        df.to_excel(w, index=False)

    print(json.dumps({
        "total_records": int(len(df)),
        "results": df.fillna("").head(500).to_dict(orient="records"),
        "out_excel": str(out_xlsx),
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()

