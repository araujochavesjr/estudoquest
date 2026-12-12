import os
import time
import re
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.chrome.options import Options
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC


def setup_chrome_driver(download_dir):
    chrome_options = Options()
    prefs = {
        "download.default_directory": download_dir,
        "download.prompt_for_download": False,
        "download.directory_upgrade": True,
        "plugins.always_open_pdf_externally": True,
    }
    chrome_options.add_experimental_option("prefs", prefs)
    return webdriver.Chrome(options=chrome_options)


def sanitize_filename(filename):
    return re.sub(r'[<>:"/\\|?*\x00-\x1F]', '', filename)


def truncate_filename(filename, max_length=150):
    if len(filename) > max_length:
        print(f"Nome da aula muito longo, truncando para {max_length} caracteres")
        filename = filename[:max_length]
    return filename


def get_lesson_name(lesson_element):
    try:
        h2_text = lesson_element.find_element(By.TAG_NAME, "h2").text
        p_text = lesson_element.find_element(By.TAG_NAME, "p").text
        lesson_name = f"{h2_text} - {p_text}".replace("/", "-").replace("\\", "-")
        lesson_name = sanitize_filename(lesson_name)
        lesson_name = truncate_filename(lesson_name)
        print(f"Nome completo da aula: {lesson_name}")
        return lesson_name
    except Exception as e:
        print(f"Erro ao obter o nome da lição: {e}")
        return "Aula_Sem_Nome"


def snapshot_pdfs(download_dir):
    return set(f for f in os.listdir(download_dir) if f.lower().endswith(".pdf"))


def wait_for_new_download(download_dir, before, timeout=120):
    """Wait for a brand-new PDF to appear and finish downloading.

    Returns the filename of the new PDF, or None on timeout.
    """
    deadline = time.time() + timeout
    last_size = None
    stable_since = None
    while time.time() < deadline:
        in_progress = [f for f in os.listdir(download_dir)
                       if f.lower().endswith((".crdownload", ".tmp", ".part"))]
        new_files = snapshot_pdfs(download_dir) - before
        if new_files:
            # Most recently created among the new ones.
            candidate = sorted(new_files,
                               key=lambda f: os.path.getctime(os.path.join(download_dir, f)),
                               reverse=True)[0]
            path = os.path.join(download_dir, candidate)
            try:
                size = os.path.getsize(path)
            except OSError:
                size = None
            if (not in_progress and size is not None and size > 0
                    and size == last_size):
                if stable_since is None:
                    stable_since = time.time()
                if time.time() - stable_since >= 2:
                    return candidate
            else:
                stable_since = None
            last_size = size
        else:
            last_size = None
            stable_since = None
        time.sleep(1)

    print("Aviso: O download demorou mais do que o esperado.")
    new_files = snapshot_pdfs(download_dir) - before
    if new_files:
        return sorted(new_files,
                      key=lambda f: os.path.getctime(os.path.join(download_dir, f)),
                      reverse=True)[0]
    return None


def rename_downloaded_file(download_dir, filename, new_name):
    new_name = sanitize_filename(new_name)
    src = os.path.join(download_dir, filename)
    dst = os.path.join(download_dir, f"{new_name}.pdf")
    if os.path.abspath(src) == os.path.abspath(dst):
        return
    base = new_name
    i = 1
    while os.path.exists(dst):
        dst = os.path.join(download_dir, f"{base}_{i}.pdf")
        i += 1
    try:
        os.rename(src, dst)
        print(f"Arquivo renomeado para: {dst}")
    except Exception as e:
        print(f"Erro ao renomear o arquivo: {e}")


def process_lesson_buttons(driver, lesson_element, download_dir):
    pdf_buttons = lesson_element.find_elements(
        By.CSS_SELECTOR, 'a.LessonButton[href*="/pdf/download/"]')

    if not pdf_buttons:
        print("Nenhum botão relevante encontrado na aula.")
        return []

    lesson_name = get_lesson_name(lesson_element)
    links = []
    for button in pdf_buttons:
        url = button.get_attribute("href")
        if url:
            links.append(url)
            before = snapshot_pdfs(download_dir)
            try:
                driver.execute_script("arguments[0].click();", button)
                print(f"Download iniciado para o URL: {url}")

                downloaded = wait_for_new_download(download_dir, before)
                if downloaded:
                    rename_downloaded_file(download_dir, downloaded, lesson_name)
                else:
                    print("Nenhum arquivo novo detectado para renomear.")
            except Exception as e:
                print(f"Erro ao clicar no botão de download: {e}")
        else:
            print("Erro: URL do botão não encontrado.")
    return links


def is_expanded(lesson_element):
    try:
        header = lesson_element.find_element(By.CLASS_NAME, "Collapse-header")
        aria = header.get_attribute("aria-expanded")
        if aria is not None:
            return aria.lower() == "true"
        cls = header.get_attribute("class") or ""
        if any(k in cls.lower() for k in ("open", "expanded", "active", "show")):
            return True
        return False
    except Exception:
        return False


def open_lesson(driver, lesson_element):
    try:
        if is_expanded(lesson_element):
            return
        lesson_header = lesson_element.find_element(By.CLASS_NAME, "Collapse-header")
        driver.execute_script("arguments[0].scrollIntoView({block: 'center'});", lesson_header)
        try:
            WebDriverWait(driver, 10).until(EC.element_to_be_clickable(lesson_header)).click()
        except Exception:
            driver.execute_script("arguments[0].click();", lesson_header)
        time.sleep(2)
    except Exception as e:
        print(f"Erro ao tentar abrir a aula: {e}")


def process_lessons(driver, download_dir):
    lessons = driver.find_elements(By.CLASS_NAME, "LessonList-item")
    if not lessons:
        print("Nenhuma aula encontrada na página.")
        return []

    lessons_list = []
    for lesson in lessons:
        open_lesson(driver, lesson)
        time.sleep(3)
        lesson_links = process_lesson_buttons(driver, lesson, download_dir)
        lessons_list.append({
            "lessonName": f"Aula {len(lessons_list) + 1}",
            "lessonLinks": lesson_links
        })
        time.sleep(1)

    print("Processamento das aulas concluído!")
    return lessons_list


if __name__ == "__main__":
    download_dir = os.path.join(os.getcwd(), "downloads")
    os.makedirs(download_dir, exist_ok=True)

    url = input("Digite o URL do curso (exemplo: https://www.estrategiaconcursos.com.br/app/dashboard/cursos/220866/aulas): ")

    driver = setup_chrome_driver(download_dir)
    driver.get(url)

    input("Pressione Enter após realizar o login manual na página...")

    try:
        lessons_data = process_lessons(driver, download_dir)
        print("Dados coletados:", lessons_data)
        print(f"Arquivos baixados em: {download_dir}")
    finally:
        driver.quit()
