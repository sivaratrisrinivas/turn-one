"""Inspect actual renders from multiple terrain types and existing game entry points."""
import os,json,subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
base=os.environ.get("BASE","http://127.0.0.1:3097")
out=Path(os.environ.get("AUDIT_OUT","/tmp/turn-arcade"));out.mkdir(parents=True,exist_ok=True)
fixtures=json.loads(subprocess.check_output(["node","scripts/arcade_fixture.ts"],text=True))
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/tmp/chromium"),args=["--no-sandbox","--disable-dev-shm-usage"])
    page=browser.new_context(viewport={"width":1366,"height":768},reduced_motion="reduce").new_page()
    errors=[];page.on("pageerror",lambda e:errors.append(str(e)))
    page.goto(base)
    expect(page.get_by_test_id("launch-btn")).to_be_visible()
    page.get_by_test_id("visual-quality").select_option("low");page.reload()
    expect(page.get_by_test_id("visual-quality")).to_have_value("low")
    page.get_by_test_id("visual-quality").select_option("high")
    page.wait_for_timeout(150)
    page.screenshot(path=str(out/"arcade-ready.png"))
    page.get_by_test_id("launch-btn").click()
    expect(page.get_by_test_id("f1-gantry")).to_be_hidden(timeout=6000)
    page.wait_for_timeout(550)
    page.screenshot(path=str(out/"arcade-live.png"))
    for fixture in fixtures:
        page.goto(base+"/?pit="+fixture["pit"])
        expect(page.get_by_role("heading",name="You're the race engineer")).to_be_visible()
        page.get_by_test_id("pit-scrub").fill(str(fixture["tick"]))
        page.wait_for_timeout(130)
        page.screenshot(path=str(out/(fixture["id"]+".png")))
    mobile=browser.new_context(viewport={"width":390,"height":844},device_scale_factor=2,is_mobile=True,has_touch=True,reduced_motion="reduce").new_page()
    mobile.on("pageerror",lambda e:errors.append(str(e)))
    mobile.goto(base)
    expect(mobile.get_by_test_id("launch-btn")).to_be_visible()
    assert mobile.evaluate("document.documentElement.scrollWidth<=innerWidth")
    mobile.get_by_test_id("launch-btn").tap()
    expect(mobile.get_by_test_id("f1-gantry")).to_be_hidden(timeout=6000)
    mobile.wait_for_timeout(450);mobile.screenshot(path=str(out/"arcade-mobile.png"))
    for label in ["Steer Left","Brake","Steer Right"]:
        r=mobile.get_by_role("button",name=label,exact=True).bounding_box()
        assert r and r["height"]>=44 and r["x"]>=0 and r["x"]+r["width"]<=390
    assert not errors,errors
    result={"quality_persistence":True,"desktop_live_render":True,"mobile_live_render":True,"terrain_replays":[f["id"] for f in fixtures],"page_errors":errors}
    (out/"arcade-browser-results.json").write_text(json.dumps(result,indent=2)+"\n");print(json.dumps(result))
    browser.close()
