"""
crawler_booking.py
Requisitos:
    pip install selenium webdriver-manager openpyxl
    # Se quiser rodar sem interface gráfica, instale também:
    # pip install pyvirtualdisplay
Arquivos necessários na mesma pasta:
    sites_booking.txt        → TXT com uma URL de Booking por linha
    Lista_Site_Comodidades_Booking.xlsx (será criado se não existir)
Uso:
    python crawler_booking.py
"""

import time
from pathlib import Path
from openpyxl import Workbook, load_workbook
from selenium import webdriver
from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.chrome.service import Service
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC
from webdriver_manager.chrome import ChromeDriverManager

# ───────────────────────────  Configurações  ─────────────────────────── #

DESC_XPATH = r'/html/body/div[4]/div/div[4]/main/div[1]/div[2]/div/div[1]/div[1]'
FACILITIES_TAB_XPATH = '//*[@id="facilities-tab-trigger"]'
COMODIDADES_XPATHS = [
    '//*[@id="hp_facilities_box"]/div[2]/section/div/div[2]/div[1]',
    '//*[@id="hp_facilities_box"]/div[2]/section/div/div[2]/div[2]',
]

EXCEL_FILE = 'Lista_Site_Comodidades_Booking.xlsx'
HEADLESS = False          # True   → roda sem abrir janela
PAGELOAD_TIMEOUT = 40

# ───────────────────────────  Selenium Driver  ───────────────────────── #

def make_driver() -> webdriver.Chrome:
    options = webdriver.ChromeOptions()
    options.add_argument('--start-maximized')
    if HEADLESS:
        options.add_argument('--headless=new')
        options.add_argument('--disable-gpu')
    options.add_argument('--log-level=3')  # suprime logs
    driver = webdriver.Chrome(
        service=Service(ChromeDriverManager().install()),
        options=options
    )
    driver.set_page_load_timeout(PAGELOAD_TIMEOUT)
    return driver

# ───────────────────────────  Excel helpers  ─────────────────────────── #

def open_or_create_workbook(path: Path):
    if path.exists():
        wb = load_workbook(path)
        ws = wb.active
    else:
        wb = Workbook()
        ws = wb.active
        ws.append(["URL", "Texto Sobre", "Comodidades"])
    return wb, ws

def append_row(ws, url: str, texto: str, comodidades: str):
    ws.append([url, texto, comodidades])

# ───────────────────────────  Parsing helpers  ───────────────────────── #

def clean_text(raw: str) -> str:
    """Normaliza múltiplos \n consecutivos (sem perder estrutura)."""
    return '\n'.join([line.strip() for line in raw.splitlines() if line.strip()])

def extract_text_sobre(driver) -> str:
    try:
        elem = WebDriverWait(driver, 10).until(
            EC.presence_of_element_located((By.XPATH, DESC_XPATH))
        )
    except Exception:
        return ''
    text = elem.get_attribute('innerText') or ''
    return clean_text(text)

def click_escape(driver):
    ActionChains(driver).send_keys(Keys.ESCAPE).perform()

def click_facilities_tab(driver):
    try:
        tab = WebDriverWait(driver, 10).until(
            EC.element_to_be_clickable((By.XPATH, FACILITIES_TAB_XPATH))
        )
        driver.execute_script("arguments[0].click();", tab)
    except Exception:
        pass

def gather_comodidades(driver) -> str:
    items, seen = [], set()
    for xpath in COMODIDADES_XPATHS:
        try:
            container = WebDriverWait(driver, 10).until(
                EC.presence_of_element_located((By.XPATH, xpath))
            )
        except Exception:
            continue
        driver.execute_script("arguments[0].scrollIntoView({block:'center'});", container)
        time.sleep(0.5)
        for li in container.find_elements(By.TAG_NAME, 'li'):
            txt = li.text.strip()
            if txt and txt not in seen and not txt.lower().startswith('principais comodidades'):
                items.append(txt)
                seen.add(txt)
    return '; '.join(items)

# ───────────────────────────  Processa cada site  ────────────────────── #

def process_site(driver, url: str):
    try:
        driver.get(url)
    except Exception as e:
        print(f"[ERRO] Timeout/carregamento em {url}: {e}")
        return '', ''
    time.sleep(5)
    click_escape(driver)
    time.sleep(2)

    texto_sobre = extract_text_sobre(driver)
    click_facilities_tab(driver)
    time.sleep(3)
    comodidades = gather_comodidades(driver)
    return texto_sobre, comodidades

# ───────────────────────────  Main  ──────────────────────────────────── #

def main():
    sites_file = Path('sites_booking.txt')   # ← ALTERAÇÃO AQUI
    if not sites_file.exists():
        print("Arquivo 'sites_booking.txt' não encontrado na pasta do script.")
        return

    urls = [u.strip() for u in sites_file.read_text(encoding='utf-8').splitlines() if u.strip()]

    wb, ws = open_or_create_workbook(Path(EXCEL_FILE))
    driver = make_driver()

    for idx, url in enumerate(urls, 1):
        print(f"[{idx}/{len(urls)}] Processando: {url}")
        texto, comodidades = process_site(driver, url)
        append_row(ws, url, texto, comodidades)
        wb.save(EXCEL_FILE)  # salva a cada iteração

    driver.quit()
    wb.save(EXCEL_FILE)
    print(f"Concluído! Planilha atualizada em: {EXCEL_FILE}")

if __name__ == '__main__':
    main()
