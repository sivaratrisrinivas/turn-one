"""Exercise actual production app quality settings, crash/retry and mobile controls.
Run the Next.js build on port 3097, then CHROMIUM_PATH=/path/to/chromium python scripts/visual_browser.py.
"""
import os,json,subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE=os.environ.get("BASE","http://127.0.0.1:3097")
OUT=Path(os.environ.get("AUDIT_OUT","/tmp/turn-one-captures"))
OUT.mkdir(parents=True,exist_ok=True)
LEGACY=BASE+"/?ghost="+json.loads(subprocess.check_output(["node","scripts/grand_fixture.ts"],text=True))["ghost"]

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/usr/bin/google-chrome"),args=["--no-sandbox","--disable-dev-shm-usage"])
    page=browser.new_page(viewport={"width":1366,"height":768})
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.goto(LEGACY)
    quality=page.get_by_test_id("visual-quality")
    quality.wait_for()
    quality.select_option("low")
    assert quality.input_value()=="low"
    page.reload()
    quality.wait_for()
    assert quality.input_value()=="low"
    quality.select_option("high")
    page.wait_for_timeout(200)
    page.screenshot(path=str(OUT/"after-app-ready.png"))
    page.keyboard.down("ArrowLeft")
    page.get_by_test_id("launch-btn").click()
    page.get_by_test_id("f1-gantry").wait_for()
    page.wait_for_timeout(300)
    page.screenshot(path=str(OUT/"after-app-gantry.png"))
    page.get_by_test_id("f1-gantry").wait_for(state="hidden")
    page.wait_for_timeout(250)
    page.screenshot(path=str(OUT/"after-app-driving.png"))
    page.get_by_test_id("forensic-banner").wait_for(timeout=10000)
    page.keyboard.up("ArrowLeft")
    page.screenshot(path=str(OUT/"after-app-crash.png"))
    page.get_by_test_id("next-attempt-btn").click()
    page.get_by_test_id("f1-gantry").wait_for()
    page.wait_for_timeout(350)
    page.screenshot(path=str(OUT/"after-app-retry.png"))

    page.emulate_media(reduced_motion="reduce")
    page.set_viewport_size({"width":390,"height":844})
    page.goto(LEGACY)
    page.get_by_test_id("gauntlet-btn").click()
    page.get_by_test_id("launch-btn").wait_for()
    page.get_by_test_id("visual-quality").select_option("balanced")
    page.wait_for_timeout(200)
    page.screenshot(path=str(OUT/"after-app-mobile-ready.png"))
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    for label in ["Steer Left","Brake","Steer Right"]:
        loc=page.get_by_role("button",name=label,exact=True)
        assert loc.is_visible()
        r=loc.bounding_box()
        assert r["height"]>=44 and r["x"]>=0 and r["x"]+r["width"]<=390
    page.get_by_test_id("launch-btn").click()
    page.get_by_test_id("f1-gantry").wait_for(state="hidden")
    page.wait_for_timeout(250)
    page.screenshot(path=str(OUT/"after-app-mobile-driving.png"))
    r=page.get_by_role("button",name="Steer Left",exact=True).bounding_box()
    page.mouse.move(r["x"]+r["width"]/2,r["y"]+r["height"]/2)
    page.mouse.down()
    page.wait_for_timeout(180)
    page.mouse.up()
    assert not errors, errors
    print("Quality persistence, gantry, drive, crash, retry, mobile controls and reduced motion passed.")
    browser.close()
