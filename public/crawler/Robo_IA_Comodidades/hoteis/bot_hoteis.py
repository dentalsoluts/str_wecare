"""
crawler_hoteis.py
───────────────────────────────────────────────────────────────────────────────
Requisitos:
    pip install selenium webdriver-manager openpyxl

Arquivos necessários (na MESMA pasta do script):
    sites_hoteis.txt                  → uma URL por linha
    Lista_Site_Comodidades_Booking.xlsx (será criado se não existir)

Uso:
    python crawler_hoteis.py
───────────────────────────────────────────────────────────────────────────────
Fluxo por URL (resumo rápido):
    1. abre a página
    2. espera 5 s  ➜ ESC (fecha pop-up)
    3. espera 2 s ➜ clica em “overlay” (se existir)
    4. captura “Sobre o imóvel” (XPath //*[@id="product-description-content"]/div/div)
    5. escreve URL + Texto Sobre na planilha
    6. clica em “Ver todas” (XPath //*[@id="PopularAmenities"]/div/div/button)
    7. espera 3 s ➜ lê container de comodidades
    8. extrai TODAS as <li> em ordem, junta por “; ” e grava na planilha
    9. espera 2 s ➜ fecha o diálogo (XPath
       //*[@id="app-layer-shopping-product-content-section-group-dialog-see-all-action-id"]/section/div[2]/button)
   10. passa para a próxima URL
───────────────────────────────────────────────────────────────────────────────
"""

import time
from pathlib import Path

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment

from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.chrome.service import Service
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC
from webdriver_manager.chrome import ChromeDriverManager


# ╭─────────────────────────── Utilidades Selenium ───────────────────────────╮
def click_if_exists(driver, xpath, timeout: float = 3.0):
    """Clica no elemento se ele existir dentro do ‘timeout’. Retorna True/False."""
    try:
        elt = WebDriverWait(driver, timeout).until(
            EC.presence_of_element_located((By.XPATH, xpath))
        )
        elt.click()
        return True
    except Exception:
        return False


def element_or_none(driver, xpath, timeout: float = 3.0):
    """Retorna WebElement ou None."""
    try:
        return WebDriverWait(driver, timeout).until(
            EC.presence_of_element_located((By.XPATH, xpath))
        )
    except Exception:
        return None


# ╭──────────────────────────── Excel helpers ────────────────────────────────╮
EXCEL_PATH = Path("Lista_Site_Comodidades_Booking.xlsx")
HEADERS = ("URL", "Texto Sobre", "Comodidades")


def open_or_create_workbook():
    if EXCEL_PATH.exists():
        wb = load_workbook(EXCEL_PATH)
        ws = wb.active
    else:
        wb = Workbook()
        ws = wb.active
        ws.append(HEADERS)
        # quebra de linha automática na colunas B e C
        for col in ("B", "C"):
            ws[f"{col}1"].alignment = Alignment(wrap_text=True)
    return wb, ws


def append_row(ws, url, text_sobre, comodidades):
    row = (url, text_sobre, comodidades)
    ws.append(row)
    # wrap nas células recém-criadas
    last_row = ws.max_row
    ws[f"B{last_row}"].alignment = Alignment(wrap_text=True)
    ws[f"C{last_row}"].alignment = Alignment(wrap_text=True)


# ╭───────────────────────────── Scraper principal ───────────────────────────╮
DESC_XPATH = '//*[@id="product-description-content"]/div/div'
OVERLAY_CLOSE_XPATH = '//*[@id="app-layer-recommendations-overlay"]/section/div[1]/button'
BTN_VER_TODAS_XPATH = '//*[@id="PopularAmenities"]/div/div/button'
AMENITIES_CONTAINER_XPATH = '//*[@id="app-layer-shopping-product-content-section-group-dialog-see-all-action-id"]/section/div[3]'
BTN_FECHAR_DIALOG_XPATH = '//*[@id="app-layer-shopping-product-content-section-group-dialog-see-all-action-id"]/section/div[2]/button'


def scrape_site(driver, url):
    driver.get(url)

    # 1) espera 5 s e envia ESC
    time.sleep(5)
    ActionChains(driver).send_keys(Keys.ESCAPE).perform()

    # 2) espera 2 s
    time.sleep(2)

    # 3) fecha overlay se existir
    click_if_exists(driver, OVERLAY_CLOSE_XPATH, timeout=2)

    # 4) coleta “Texto Sobre”
    text_sobre = ""
    desc_parent = element_or_none(driver, DESC_XPATH, timeout=4)
    if desc_parent:
        # pega todos os divs imediatos → mantém hierarquia e quebras de linha
        divs = desc_parent.find_elements(By.XPATH, "./*")
        if divs:
            text_sobre = "\n".join(d.text.strip() for d in divs if d.text.strip())
        else:  # fallback para .text
            text_sobre = desc_parent.text.strip()

    # 5) grava URL + Texto Sobre (comodidades virão depois)
    return text_sobre


def scrape_amenities(driver):
    """Retorna string de comodidades separadas por ‘; ’ (ou str vazia)."""
    # clica em “Ver todas”
    if not click_if_exists(driver, BTN_VER_TODAS_XPATH, timeout=3):
        return ""

    time.sleep(3)  # espera container aparecer

    container = element_or_none(driver, AMENITIES_CONTAINER_XPATH, timeout=4)
    if not container:
        click_if_exists(driver, BTN_FECHAR_DIALOG_XPATH, timeout=2)
        return ""

    # coleta todos os <li> (sem títulos)
    items = container.find_elements(By.XPATH, ".//ul/li")
    amenities = [itm.text.strip() for itm in items if itm.text.strip()]
    comodidades = "; ".join(dict.fromkeys(amenities))  # remove duplicados, mantém ordem

    time.sleep(2)  # passo 12
    click_if_exists(driver, BTN_FECHAR_DIALOG_XPATH, timeout=2)

    return comodidades


# ╭───────────────────────────── Main routine ────────────────────────────────╮
def main():
    # Chrome headless opcional
    chrome_opts = webdriver.ChromeOptions()
    # chrome_opts.add_argument("--headless=new")  # descomente se quiser sem UI
    chrome_opts.add_argument("--start-maximized")

    driver = webdriver.Chrome(
        service=Service(ChromeDriverManager().install()), options=chrome_opts
    )

    wb, ws = open_or_create_workbook()

    try:
        with open("sites_hoteis.txt", encoding="utf-8") as f:
            urls = [line.strip() for line in f if line.strip()]

        for idx, url in enumerate(urls, 1):
            print(f"[{idx}/{len(urls)}] Processando: {url}")
            try:
                text_sobre = scrape_site(driver, url)
                comodidades = scrape_amenities(driver)
                append_row(ws, url, text_sobre, comodidades)
            except Exception as e:
                print(f"  ⚠️  Erro em {url}: {e}")

    finally:
        wb.save(EXCEL_PATH)
        driver.quit()


if __name__ == "__main__":
    main()
