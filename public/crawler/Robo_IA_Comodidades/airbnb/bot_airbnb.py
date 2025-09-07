import os, time, datetime
import requests                         # ───── p/ baixar imagens
from urllib.parse import urlparse
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC
from selenium.webdriver.common.action_chains import ActionChains
from selenium.common.exceptions import (
    TimeoutException, NoSuchElementException,
    ElementClickInterceptedException, StaleElementReferenceException,
)
from openpyxl import Workbook, load_workbook

# BX Inclusão - BEGIN
import json

def append_to_json_result(obj): #mudar caminho 
    with open("C:/Users/romul/OneDrive/Desktop/Projetos Wagner/crawler-wecare/public/resultados.json", "a", encoding="utf-8") as f:
        f.write(json.dumps(obj, ensure_ascii=False) + "\n")

with open("C:/Users/romul/OneDrive/Desktop/Projetos Wagner/crawler-wecare/public/resultados.json", "w", encoding="utf-8") as f:
    pass  # isso limpa o arquivo

# ───────── ENV CONFIG ───────── #
from dotenv import load_dotenv

# Caminho absoluto do .env
dotenv_path = "/root/str/str-backend/.env"
load_dotenv(dotenv_path=dotenv_path)

# Agora a variável BOT_ENV será lida corretamente
BOT_ENV = os.getenv("BOT_ENV", "local")
# print(f"BOT_ENV é: {BOT_ENV}")  # Para debug opcional

if BOT_ENV == "local":
    EXCEL_FILE = "C:/Users/romul/OneDrive/Desktop/Projetos Wagner/crawler-wecare/public/crawler/Robo_IA_Comodidades/airbnb/Lista_Site_Comodidades_Airbnb.xlsx"
    json_path = "C:/Users/romul/OneDrive/Desktop/Projetos Wagner/crawler-wecare/public/resultados.json"
else:
    EXCEL_FILE = "/root/str/str-backend/public/crawler/Robo_IA_Comodidades/airbnb/Lista_Site_Comodidades_Airbnb.xlsx"
    json_path = "/root/str/str-frontend/public/resultados.json"
# BX Inclusão - END

# ───────── CONFIGURAÇÕES GERAIS ───────── #
LIST_FILE  = "sites_airbnb.txt"
# Bx Comentário
# EXCEL_FILE = "Lista_Site_Comodidades_Airbnb.xlsx"
WAIT       = 20
HEADLESS   = False

# ───── XPaths usados no fluxo de imagens ───── #
THUMB_XP   = '//*[@id="site-content"]/div/div[1]/div[1]/div[1]/div[2]/div/div/div/div/div/div[1]/div/div[1]/div/div[1]/div'
BTN_XP     = '//*[@id="site-content"]/div/div[1]/div[1]/div[1]/div[2]/div/div/div/div/div/div[1]/div/div[2]/button'
GALLERY_XP = '/html/body/div[9]/div/div/section/div/div/div[2]/div/section'

# ───────── UTILITÁRIOS ───────── #
def init_driver():
    opts = webdriver.ChromeOptions()
    if HEADLESS:
        opts.add_argument("--headless=new")
    opts.add_argument("--disable-gpu")
    opts.add_argument("--window-size=1920,1080")
    return webdriver.Chrome(options=opts)

def ensure_workbook():
    if not os.path.exists(EXCEL_FILE):
        wb = Workbook()
        ws = wb.active
        ws.title = "Dados"
        ws.append(["URL", "Texto Sobre", "Comodidades"])
        wb.save(EXCEL_FILE)

def safe_save(wb, file_name=EXCEL_FILE, max_wait=5):
    t0 = time.time()
    while True:
        try:
            wb.save(file_name)
            return
        except PermissionError:
            if time.time() - t0 > max_wait:
                ts  = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
                alt = f"{file_name.split('.xlsx')[0]}_{ts}.lock.xlsx"
                wb.save(alt)
                print(f"⚠️  Arquivo em uso – salvei cópia: {alt}")
                return
            time.sleep(1)

def append_row_excel(url, texto_sobre, comodidades):
    ensure_workbook()
    wb = load_workbook(EXCEL_FILE)
    ws = wb.active
    ws.append([url, texto_sobre, comodidades])
    safe_save(wb)

def read_urls():
    with open(LIST_FILE, encoding="utf-8") as f:
        return [u.rstrip("\n") for u in f if u.strip()]

# ───────── CLIQUE ANTI-STALE + ROLO ───────── #
def click_xpath_retry(driver, xpaths, attempts=12, scroll_step=800):
    if isinstance(xpaths, str):
        xpaths = [xpaths]

    last_exc = None
    for _ in range(attempts):
        for xp in xpaths:
            try:
                elem = WebDriverWait(driver, 3).until(
                    EC.element_to_be_clickable((By.XPATH, xp)))
                driver.execute_script(
                    "arguments[0].scrollIntoView({block:'center'});", elem)
                time.sleep(0.25)
                elem.click()
                return
            except TimeoutException:
                continue
            except (StaleElementReferenceException,
                    ElementClickInterceptedException) as e:
                last_exc = e
                time.sleep(0.6)
        driver.execute_script(f"window.scrollBy(0,{scroll_step});")
        time.sleep(0.4)
    raise last_exc or Exception(f"Falha ao localizar/clicar em {xpaths}")

# ───────── funções de apoio ao download de fotos ───────── #
def sanitize_folder_name(raw_url: str) -> str:
    """
    Constrói o nome da pasta **exatamente a partir da string presente no
    arquivo sites_airbnb.txt** (sem nenhuma modificação de redirecionamento),
    trocando apenas caracteres proibidos por '_' para ser compatível
    com o sistema de arquivos.
    """
    allowed = "-_.() abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
    return "".join(c if c in allowed else "_" for c in raw_url)[:180]

def find_elem_with_scroll(driver, xpath, first_up=True, step=700, tries=30):
    direction = -step if first_up else step
    for _ in range(tries):
        try:
            return driver.find_element(By.XPATH, xpath)
        except NoSuchElementException:
            driver.execute_script(f"window.scrollBy(0,{direction});")
            time.sleep(0.25)
    direction *= -1
    for _ in range(tries * 2):
        try:
            return driver.find_element(By.XPATH, xpath)
        except NoSuchElementException:
            driver.execute_script(f"window.scrollBy(0,{direction});")
            time.sleep(0.25)
    raise NoSuchElementException(f"Elemento não encontrado: {xpath}")

def scroll_container_to_bottom(driver, container, pause=0.35):
    last, steady = 0, 0
    while steady < 5:
        driver.execute_script(
            "arguments[0].scrollBy(0, arguments[0].clientHeight);", container)
        time.sleep(pause)
        new = driver.execute_script("return arguments[0].scrollHeight", container)
        if new == last:
            steady += 1
        else:
            steady = 0
        last = new

def exhaustive_scroll(driver, container):
    elems = container.find_elements(By.XPATH, ".//*")
    for el in elems:
        try:
            driver.execute_script("arguments[0].scrollIntoView({block:'center'});", el)
            time.sleep(0.04)
        except StaleElementReferenceException:
            continue

def save_listing_images(driver, original_url):
    try:
        find_elem_with_scroll(driver, THUMB_XP)
        click_xpath_retry(driver, BTN_XP)
        time.sleep(1.2)

        gallery = WebDriverWait(driver, 8).until(
            EC.presence_of_element_located((By.XPATH, GALLERY_XP)))

        scroll_container_to_bottom(driver, gallery)
        exhaustive_scroll(driver, gallery)
        time.sleep(0.8)

        img_elems = gallery.find_elements(By.XPATH, ".//img")
        urls = []
        for im in img_elems:
            src = (im.get_attribute("data-original-uri") or
                   im.get_attribute("src") or "").strip()
            if src.startswith("http") and not src.startswith("data") and src not in urls:
                urls.append(src)

        if not urls:
            print("⚠️  Nenhuma imagem encontrada para baixar.")
            return

        folder = sanitize_folder_name(original_url)
        os.makedirs(folder, exist_ok=True)
        for i, link in enumerate(urls, 1):
            ext = os.path.splitext(urlparse(link).path)[1] or ".jpg"
            fname = os.path.join(folder, f"{i:03d}{ext}")
            try:
                r = requests.get(link, timeout=25)
                r.raise_for_status()
                with open(fname, "wb") as f:
                    f.write(r.content)
            except Exception as e:
                print(f"   • Falhou {link}: {e}")

        print(f"📸  {len(urls)} imagens salvas em “{folder}”.")
    except Exception as e:
        print(f"⚠️  Erro no fluxo de imagens: {e}")
    finally:
        try:
            close_modal(driver)
        except Exception:
            pass

# ───────── HANDLERS DE POP-UPS ───────── #
def dismiss_translation_dialog(driver):
    try:
        driver.find_element(
            By.XPATH, "/html/body/div[9]/div/div/section/div/div/div[2]/div/div[1]/button"
        ).click()
        ActionChains(driver).send_keys(Keys.ESCAPE).perform()
    except NoSuchElementException:
        pass

def dismiss_feedback_dialog(driver):
    try:
        driver.find_element(
            By.XPATH, "//*[@id='react-application']/div/div/div[1]/div/div[2]/section/div/div[2]/div[1]/button"
        ).click()
    except NoSuchElementException:
        pass

def close_modal(driver):
    for sel in [
        "//button[@aria-label='Fechar']",
        "/html/body/div[9]/div/div/section/div/div/div[2]/div/div[1]/button/span",
    ]:
        try:
            driver.find_element(By.XPATH, sel).click()
            return
        except NoSuchElementException:
            continue
    ActionChains(driver).send_keys(Keys.ESCAPE).perform()
    time.sleep(0.6)

# ───────── EXTRAÇÕES ───────── #
def extract_sobre_text(driver):
    try:
        modal = WebDriverWait(driver, 4).until(
            EC.presence_of_element_located((By.XPATH, "(//div[@role='dialog'])[last()]")))
    except TimeoutException:
        return "[NÃO ENCONTRADO]"

    try:
        scrollable = modal.find_element(
            By.XPATH,
            ".//div[@data-section-id='DESCRIPTION_MODAL']/ancestor::div[@role='dialog']//div[./div[@data-section-id='DESCRIPTION_MODAL']]"
        )
    except NoSuchElementException:
        scrollable = modal

    scroll_container_to_bottom(driver, scrollable)
    texto = driver.execute_script("return arguments[0].innerText;", scrollable) or ""
    texto = texto.replace("\r\n", "\n").strip()
    return texto if texto else "[NÃO ENCONTRADO]"

def extract_amenities(driver):
    try:
        header = WebDriverWait(driver, 10).until(
            EC.presence_of_element_located(
                (By.XPATH, "//h1[contains(.,'O que esse lugar oferece')]")))
    except (TimeoutException, StaleElementReferenceException):
        return "[NÃO ENCONTRADO]"

    modal = header.find_element(By.XPATH, "ancestor::div[@role='dialog']")
    scroll_container_to_bottom(driver, modal)

    inc, exc = [], []
    for d in modal.find_elements(By.XPATH, ".//del"):
        if d.text.strip():
            exc.append(d.text.strip())
    for d in modal.find_elements(By.XPATH, ".//*[contains(text(),'Indisponível')]"):
        if d.text.strip():
            exc.append(d.text.strip())
    for div in modal.find_elements(By.XPATH, ".//div[contains(@id,'row-title')]"):
        if div.text.strip():
            try:
                div.find_element(By.XPATH, "ancestor::del")
            except NoSuchElementException:
                inc.append(div.text.strip())

    uniq = lambda s: list(dict.fromkeys(s))
    return "; ".join(uniq(inc) + [f"{e} (Não inclusa)" for e in uniq(exc)]) or "[NÃO ENCONTRADO]"

# ───────── WORKFLOW PRINCIPAL ───────── #
def main():
    for file_url in read_urls():                # ← string exatamente como no arquivo
        driver = init_driver()
        try:
            driver.get(file_url)
            driver.execute_script("window.scrollTo(0,0);")
            time.sleep(5)

            ActionChains(driver).send_keys(Keys.ESCAPE).perform()
            dismiss_translation_dialog(driver)
            dismiss_feedback_dialog(driver)

            # --- “Sobre este espaço” ---
            about_xpaths = [
                '//*[@id="site-content"]/div/div[1]/div[3]/div/div[1]/div/div[4]/div/div[2]/div[2]/button',
                '//*[@id="site-content"]/div/div[1]/div[3]/div/div[1]/div/div[5]/div/div[2]/div[2]/button',
                '//*[@id="site-content"]/div/div[1]/div[3]/div/div[1]/div/div[6]/div/div/div[2]/button',
                '//button[.//span[contains(text(),"Mostrar mais")]]',
            ]
            try:
                click_xpath_retry(driver, about_xpaths)
                time.sleep(1.2)
                texto_sobre = extract_sobre_text(driver)
                close_modal(driver)
            except Exception:
                texto_sobre = "[NÃO ENCONTRADO]"

            # --- “Comodidades” ---
            amen_xpaths = [
                '//*[@id="site-content"]/div/div[1]/div[3]/div/div[1]/div/div[7]/div/div[2]/section/div[3]/button',
                '//button[.//span[contains(text(),"comodidade")]]',
            ]
            try:
                click_xpath_retry(driver, amen_xpaths)
                time.sleep(1.2)
                comodidades = extract_amenities(driver)
                close_modal(driver)
            except Exception:
                comodidades = "[NÃO ENCONTRADO]"

            append_row_excel(file_url, texto_sobre, comodidades)

            # ───── download de todas as fotos ───── #
            save_listing_images(driver, file_url)

            print(f"✓ Processado: {file_url}")

            # BX iNCLUSÃO 2 - BEGIN
            append_to_json_result({
                "url": file_url,
                "sobre": texto_sobre,
                "comodidades": comodidades
            })
            # BX INCLUSÃO 2 - END

        except Exception as e:
            print(f"✗ ERRO em {file_url}: {e}")

        finally:
            driver.quit()
            time.sleep(1)

    print("\n>>> Concluído! Planilha e imagens atualizadas.")

    import subprocess

    print("⏭️  Iniciando verificação das imagens…")
    subprocess.run(["python", "verifica_imagens_airbnb.py"], check=True)

if __name__ == "__main__":
    main()
