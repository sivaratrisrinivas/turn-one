"""Real browser acceptance checks for the player-feedback release.

Run against a production Next.js server:
  CHROMIUM_PATH=/path/to/chromium python scripts/feedback_browser.py
"""
import os, json, subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

BASE=os.environ.get("BASE","http://127.0.0.1:3097")
OUT=Path(os.environ.get("AUDIT_OUT","/tmp/turn-feedback"))
OUT.mkdir(parents=True,exist_ok=True)
LEGACY=BASE+"/?ghost="+json.loads(subprocess.check_output(["node","scripts/grand_fixture.ts"],text=True))["ghost"]

def snapshot(page,name):
    page.screenshot(path=str(OUT/name))

def daily_sessions(page):
    return page.evaluate("""()=>Object.keys(localStorage).filter(k=>(k.startsWith('turn-one-session-v1:daily-endurance:')||k.startsWith('turn-one-session-v1:daily-reactive:')||k.startsWith('turn-one-session-v1:daily-three-turn:'))).map(k=>JSON.parse(localStorage.getItem(k)))""")

def lose(page,launch,review=False):
    page.keyboard.down("ArrowLeft")
    launch.click()
    expect(page.get_by_test_id("f1-gantry")).to_be_hidden(timeout=5000)
    if review:
        expect(page.get_by_test_id("incident-review")).to_be_visible(timeout=7000)
        page.keyboard.up("ArrowLeft")
        snapshot(page,"crash-review.png")
        expect(page.get_by_test_id("incident-review")).to_be_hidden(timeout=5000)
    else:
        # Reduced-motion media mode suppresses replay without suppressing the crash.
        page.wait_for_function("""()=>document.querySelector('[data-testid=forensic-banner]')||document.querySelector('[data-testid=summary-modal]')""",timeout=7000)
        page.keyboard.up("ArrowLeft")

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/usr/bin/google-chrome"),args=["--no-sandbox","--disable-dev-shm-usage"])
    page=browser.new_page(viewport={"width":1366,"height":768})
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.goto(LEGACY)
    launch=page.get_by_test_id("launch-btn")
    expect(launch).to_be_visible()
    expect(page.get_by_test_id("race-objective")).to_contain_text("Start last. Finish first.")
    expect(page.get_by_test_id("race-objective")).to_contain_text("6 of 6 tries left")
    expect(page.get_by_test_id("hud-attempts")).to_have_text("TRY 1/6")
    expect(page.get_by_test_id("hud-turn")).to_have_text("TURN 1/10")
    snapshot(page,"desktop-start.png")
    page.keyboard.down("ArrowLeft")
    launch.click()
    expect(page.get_by_test_id("f1-gantry")).to_be_hidden(timeout=5000)
    expect(page.get_by_test_id("hud-controls")).to_be_hidden()
    expect(page.get_by_test_id("hud-attempts")).to_have_text("TRY 1/6")
    snapshot(page,"desktop-drive.png")
    expect(page.get_by_test_id("incident-review")).to_be_visible(timeout=7000)
    page.keyboard.up("ArrowLeft")
    snapshot(page,"crash-review.png")
    expect(page.get_by_test_id("forensic-banner")).to_be_visible(timeout=5000)
    expect(page.get_by_test_id("forensic-banner")).to_contain_text("5 TRIES LEFT")
    expect(page.get_by_test_id("incident-lesson")).to_be_visible()
    snapshot(page,"after-crash.png")
    assert len(daily_sessions(page)[0]["attempts"])==1
    # Abandon a running attempt on reload. A spent try cannot be recovered.
    page.get_by_test_id("next-attempt-btn").click()
    expect(page.get_by_test_id("f1-gantry")).to_be_hidden(timeout=5000)
    page.wait_for_function("""()=>Object.keys(localStorage).some(k=>(k.includes('daily-endurance:')||k.includes('daily-reactive:')||k.includes('daily-three-turn:'))&&JSON.parse(localStorage.getItem(k)).pendingAttempt)""")
    page.reload()
    expect(page.get_by_test_id("race-objective")).to_contain_text("4 of 6 tries left")
    assert daily_sessions(page)[0]["attempts"][-1]["crashMessage"]=="Run interrupted (try used)"
    page.emulate_media(reduced_motion="reduce")
    for n in range(3,7):
        lose(page,page.get_by_test_id("launch-btn") if n==3 else page.get_by_test_id("next-attempt-btn"))
        assert len(daily_sessions(page)[0]["attempts"])==n
        assert page.get_by_test_id("incident-review").count()==0
    expect(page.get_by_test_id("summary-modal")).to_contain_text("No tries left")
    expect(page.get_by_test_id("launch-btn")).to_have_count(0)
    page.reload()
    expect(page.get_by_test_id("summary-modal")).to_contain_text("No tries left")
    assert len(daily_sessions(page)[0]["attempts"])==6
    snapshot(page,"daily-complete.png")
    page.get_by_test_id("summary-modal").get_by_role("button",name="FREE PRACTICE").click()
    expect(page.get_by_test_id("race-objective")).to_contain_text("Unlimited tries.")
    expect(page.get_by_test_id("hud-turn")).to_have_text("TURN 1/1")
    for n in range(1,8):
        lose(page,page.get_by_test_id("launch-btn") if n==1 else page.get_by_test_id("next-attempt-btn"))
        expect(page.get_by_test_id("hud-attempts")).to_have_text("UNLIMITED")
        expect(page.get_by_test_id("forensic-banner")).to_be_visible()
    practice=page.evaluate("""()=>Object.keys(localStorage).filter(k=>k.includes('free-practice:')).map(k=>JSON.parse(localStorage.getItem(k)))[0]""")
    assert practice["attempts"][-1]["attemptNumber"]==7 and len(practice["attempts"])==6
    assert len(daily_sessions(page)[0]["attempts"])==6
    snapshot(page,"practice-seven.png")

    mobile=browser.new_page(viewport={"width":390,"height":844},device_scale_factor=2,has_touch=True,is_mobile=True)
    mobile.emulate_media(reduced_motion="reduce")
    mobile.on("pageerror",lambda e:errors.append(str(e)))
    mobile.goto(LEGACY)
    expect(mobile.get_by_test_id("race-objective")).to_be_visible()
    expect(mobile.get_by_test_id("launch-btn")).to_be_visible()
    assert mobile.evaluate("document.documentElement.scrollWidth<=innerWidth")
    snapshot(mobile,"mobile-start.png")
    mobile.get_by_test_id("launch-btn").tap()
    expect(mobile.get_by_test_id("f1-gantry")).to_be_hidden(timeout=5000)
    expect(mobile.get_by_test_id("hud-attempts")).to_have_text("TRY 1/6")
    expect(mobile.get_by_test_id("hud-turn")).to_have_text("TURN 1/10")
    for label in ["Steer Left","Brake","Steer Right"]:
        r=mobile.get_by_role("button",name=label,exact=True).bounding_box()
        assert r["height"]>=44 and r["x"]>=0 and r["x"]+r["width"]<=390
    snapshot(mobile,"mobile-drive.png")
    rect=mobile.get_by_role("button",name="Steer Left",exact=True).bounding_box()
    cdp=mobile.context.new_cdp_session(mobile)
    cdp.send("Input.dispatchTouchEvent",{"type":"touchStart","touchPoints":[{"x":rect["x"]+rect["width"]/2,"y":rect["y"]+rect["height"]/2}]})
    expect(mobile.get_by_test_id("forensic-banner")).to_be_visible(timeout=7000)
    cdp.send("Input.dispatchTouchEvent",{"type":"touchEnd","touchPoints":[]})
    expect(mobile.get_by_test_id("hud-attempts")).to_have_text("5 LEFT")
    expect(mobile.get_by_test_id("incident-review")).to_have_count(0)
    snapshot(mobile,"mobile-crash.png")
    assert not errors,errors
    results={"daily_attempts":6,"interrupted_attempt_counted":True,"practice_attempts":7,"daily_attempts_unchanged_by_practice":True,"reduced_motion_review_skipped":True,"mobile_touch":True,"page_errors":errors}
    (OUT/"feedback-browser-results.json").write_text(json.dumps(results,indent=2))
    print(json.dumps(results))
    browser.close()
