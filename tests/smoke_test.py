import os
import sys
from selenium import webdriver
from selenium.webdriver.chrome.options import Options
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait

url = os.environ.get("TEST_URL", "https://himalayan-connect.vercel.app")

options = Options()
options.add_argument("--headless=new")
options.add_argument("--no-sandbox")
options.add_argument("--disable-dev-shm-usage")
options.add_argument("--window-size=1920,1080")

driver = None
try:
    driver = webdriver.Chrome(options=options)
    driver.set_page_load_timeout(45)
    driver.get(url)
    WebDriverWait(driver, 20).until(
        lambda d: d.execute_script("return document.readyState") == "complete"
        and d.find_element(By.TAG_NAME, "body").text.strip() != ""
    )
    print(f"PASS Frontend: {url} ({driver.title})")
except Exception as exc:
    print(f"FAIL Frontend: {url} -> {exc}")
    sys.exit(1)
finally:
    if driver is not None:
        driver.quit()