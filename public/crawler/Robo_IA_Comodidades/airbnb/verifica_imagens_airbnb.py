#!/usr/bin/env python3
# -*- coding: utf-8 -*-

"""
verifica_imagens_airbnb_v3.py
─────────────────────────────
• Entrada  : Lista_Site_Comodidades_Airbnb.xlsx   (URL | Sobre | Comodidades)
• Fotos    : 1 pasta por URL  (nome = URL sanitizada) com *.jpg|png|webp
• Saída    : Verificacao_Fotos.xlsx
             (URL | amenity-1 | amenity-2 | … | TRUE/FALSE)

NOVO ➜  Itens marcados como “Indisponível:” ou “(Não inclusa)”
são tratados como **negativos**:  
‒ se o objeto **não aparecer** em NENHUMA foto ⇒ TRUE  
‒ se aparecer ao menos em 1 foto ⇒ FALSE
"""

import os, re, json, time, base64, dotenv, ast, textwrap, sys
from typing import List, Dict, Tuple
from openpyxl import load_workbook, Workbook
import openai
from tqdm import tqdm

# ───── PARAMETROS BÁSICOS ───────────────────────────────────────────────── #
INPUT_XLSX   = "Lista_Site_Comodidades_Airbnb.xlsx"
OUTPUT_XLSX  = "C:/Users/romul/OneDrive/Desktop/Projetos Wagner/crawler-wecare/public/Verificacao_Fotos.xlsx"
# OUTPUT_XLSX  = "Verificacao_Fotos.xlsx"
IMG_ROOT     = "."

BATCH_SIZE   = 6
REQUEST_GAP  = 1.5
MAX_RETRY    = 3
TIMEOUT_S    = 90
TEMP         = 0
LOG_MAX_LEN  = 400

MODEL_IMG    = "gpt-4o"
MODEL_TXT    = "gpt-3.5-turbo"
# ─────────────────────────────────────────────────────────────────────────── #

ALLOWED = "-_.() abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
def sanitize(url: str) -> str:
    return "".join(c if c in ALLOWED else "_" for c in url)[:180]

def split_comods(raw: str) -> List[str]:
    return [c.strip() for c in raw.split(";") if c.strip()]

# ─── Parser de comodidade ───────────────────────────────────────────────── #
NEG_PAT = re.compile(r"\((.*?)não inclus[ao].*?\)", re.I)
def parse_item(label: str) -> Tuple[str, bool]:
    """
    Devolve (nome_base, negativo?)
    • 'Indisponível: Piscina'      → ('Piscina', True)
    • 'Piscina (Não inclusa)'      → ('Piscina', True)
    • 'Piscina'                    → ('Piscina', False)
    """
    negative = False
    txt = label.strip()

    # prefixo “Indisponível: …”
    if txt.lower().startswith(("indisponível", "indisponivel")):
        negative = True
        txt = txt.split(":", 1)[-1].strip()

    # sufixo “(Não inclusa) …”
    if NEG_PAT.search(txt):
        negative = True
        txt = NEG_PAT.sub("", txt).strip()

    # remove quaisquer parênteses finais residuais
    txt = re.sub(r"\s*\([^)]*\)\s*$", "", txt).strip(" -")
    return txt, negative

def img_to_data_uri(path: str) -> str:
    with open(path, "rb") as f:
        b64 = base64.b64encode(f.read()).decode()
    ext = (os.path.splitext(path)[1][1:] or "jpeg").lower()
    return f"data:image/{ext};base64,{b64}"

# ─── LOGGING ─────────────────────────────────────────────────────────────── #
def log(msg: str) -> None:
    print(msg, flush=True)

def preview(text: str, l: int = LOG_MAX_LEN) -> str:
    return textwrap.shorten(text.replace("\n", " "), width=l, placeholder="…")

# ─── OPENAI CLIENT ───────────────────────────────────────────────────────── #
def get_client() -> openai.OpenAI:
    dotenv.load_dotenv()
    key = os.getenv("OPENAI_API_KEY")
    if not key:
        raise SystemExit("❌  Defina OPENAI_API_KEY em variável de ambiente ou .env")
    return openai.OpenAI(api_key=key, timeout=TIMEOUT_S, max_retries=MAX_RETRY)

# ─── Robust JSON loader ──────────────────────────────────────────────────── #
def safe_json_load(s: str):
    for fn in (json.loads, ast.literal_eval):
        try:
            return fn(s)
        except Exception:
            pass
    m = re.search(r"\{.*\}", s, re.S)
    if m:
        try:
            return json.loads(m.group(0))
        except Exception:
            pass
    return {}

# ─── GPT HELPERS ─────────────────────────────────────────────────────────── #
SYS_IMG = (
    "Você é um classificador de imagens. "
    "Responda SOMENTE JSON válido (aspas DUPLAS). "
    "Formato: {\"item\": true/false, …}. "
    "Marque true se o item aparecer em PELO MENOS UMA imagem."
)
USR_IMG_TMPL = (
    "Checklist:\n{checklist}\n\n"
    "Indique se cada item aparece em alguma das imagens enviadas."
)

def gpt_check_imagesOld(imgs: List[str], checklist: List[str], client) -> Dict[str, bool]:
    payload_imgs = [
        {"type": "image_url", "image_url": {"url": img_to_data_uri(p)}} for p in imgs
    ]
    user_msg = USR_IMG_TMPL.format(checklist=json.dumps(checklist, ensure_ascii=False))

    for attempt in range(1, MAX_RETRY+1):
        try:
            log(f"   📨 lote com {len(imgs)} img – tentativa {attempt}")
            r = client.chat.completions.create(
                model       = MODEL_IMG,
                temperature = TEMP,
                messages    = [
                    {"role":"system","content":SYS_IMG},
                    {"role":"user",  "content":[{"type":"text","text":user_msg}]+payload_imgs},
                ],
                max_tokens  = 5000,
            )
            raw = r.choices[0].message.content.strip()
            log(f"   🛬 resp preview: {preview(raw)}")
            parsed = safe_json_load(raw)
            if parsed:
                return parsed
            raise ValueError("resposta não-JSON")
        except Exception as e:
            if attempt == MAX_RETRY:
                log(f"⚠️  Falha final (imagens): {e}")
            else:
                log(f"↻ retry {attempt}/{MAX_RETRY}: {e}")
                time.sleep(2**attempt)
    # fallback – tudo false
    return {k: False for k in checklist}

SYS_TXT = (
    "Você é um extrator de comodidades de anúncios imobiliários. "
    "Responda SOMENTE JSON array com as comodidades (sem duplicatas)."
)
def gpt_extract_amenitiesOld(texto: str, client) -> List[str]:
    prompt = (
        "Liste TODAS as comodidades explicitamente citadas no texto a seguir "
        "(ex.: piscina, ar-condicionado, wifi, elevador, varanda, …). "
        "Responda só JSON array."
    )
    for attempt in range(1, MAX_RETRY+1):
        try:
            r = client.chat.completions.create(
                model       = MODEL_TXT,
                temperature = 0,
                messages    = [
                    {"role":"system","content":SYS_TXT},
                    {"role":"user",  "content":prompt+"\n\nTexto:\n"+texto},
                ],
                max_tokens  = 300,
            )
            raw = r.choices[0].message.content.strip()
            log(f"   🛬 TXT resp preview: {preview(raw)}")
            lst = safe_json_load(raw)
            if isinstance(lst, list):
                return lst
            raise ValueError("resposta não-array")
        except Exception as e:
            if attempt == MAX_RETRY:
                log(f"⚠️  Falha final (texto): {e}")
            else:
                time.sleep(2**attempt)
    return []

def gpt_extract_amenities(texto: str, client) -> List[str]:
    # MOCK: sempre devolve 2 comodidades falsas para teste
    return ["Piscina", "Wi-Fi"]

def gpt_check_images(imgs: List[str], checklist: List[str], client) -> Dict[str, bool]:
    # MOCK: marca todos os itens como False (não encontrados)
    return {item: False for item in checklist}


# ─── MAIN ────────────────────────────────────────────────────────────────── #
def main() -> None:
    client = get_client()

    print("🚀 Verificador iniciado...")

    wb_in = load_workbook(INPUT_XLSX)
    rows  = list(wb_in.active.iter_rows(min_row=2, values_only=True))
    if not rows:
        raise ValueError("Planilha vazia.")

    cache_txt: Dict[str, List[str]] = {}
    checklist_global = set()
    per_url_meta: List[List[Tuple[str,str,bool]]] = []  # [(label, base, neg)]

    log("📋 Extraindo comodidades do campo 'Sobre'…")
    for _, sobre, comod_raw in tqdm(rows, desc="TXT", leave=False):
        labels = split_comods(comod_raw)
        if sobre not in cache_txt:
            cache_txt[sobre] = gpt_extract_amenities(sobre, client)
            time.sleep(REQUEST_GAP)
        labels.extend(cache_txt[sobre])

        meta = []
        for lbl in labels:
            base, neg = parse_item(lbl)
            meta.append((lbl, base, neg))
            checklist_global.add(lbl)
        per_url_meta.append(meta)

    checklist_global = sorted(checklist_global, key=str.lower)
    log(f"📑 Checklist global: {len(checklist_global)} itens.")

    print(f"🔎 Processando imagens")

    # 2 – processa imagens
    results = []
    log("\n🔍 Verificando imagens…")
    for idx, ((url, _, _), meta) in enumerate(tqdm(list(zip(rows, per_url_meta)), desc="IMG")):
        folder = os.path.join(IMG_ROOT, sanitize(url))
        status = {lbl: False for lbl in checklist_global}

        log(f"\n=== {idx+1}/{len(rows)}  {url}")
        if not os.path.isdir(folder):
            log(f"⚠️  Pasta não encontrada: {folder}")
            results.append((url, status))
            continue

        pics = sorted(p for p in os.listdir(folder)
                      if p.lower().endswith((".jpg",".jpeg",".png",".webp")))
        log(f"   {len(pics)} imagem(ns)")

        # checklist enviado ao GPT (apenas nomes base únicos)
        gpt_items = sorted({base for _, base, _ in meta})
        for i in range(0, len(pics), BATCH_SIZE):
            lote_paths = [os.path.join(folder, p) for p in pics[i:i+BATCH_SIZE]]
            log(f"   → Lote {i//BATCH_SIZE+1}: {', '.join(os.path.basename(p) for p in lote_paths)}")
            resp = gpt_check_images(lote_paths, gpt_items, client)

            for lbl, base, neg in meta:
                seen = resp.get(base, False)
                status[lbl] = (not seen) if neg else seen
            time.sleep(REQUEST_GAP)

        results.append((url, status))

    # 3 – gera planilha
    log("\n💾 Gravando planilha…")
    wb_out = Workbook()
    ws_out = wb_out.active
    ws_out.title = "Checagem"
    ws_out.append(["URL", *checklist_global])
    for url, dic in results:
        ws_out.append([url, *[dic[i] for i in checklist_global]])
    wb_out.save(OUTPUT_XLSX)
    log(f"\n✅ Planilha gerada → {OUTPUT_XLSX}")

    # 🧹 Limpa a planilha de entrada (mantém apenas o cabeçalho)
    log("🧹 Limpando planilha de entrada…")
    wb_in.active.delete_rows(2, wb_in.active.max_row)
    wb_in.save(INPUT_XLSX)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        sys.exit("\n⛔ Interrompido pelo usuário.")
