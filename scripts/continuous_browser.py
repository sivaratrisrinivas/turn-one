"""Production browser acceptance: continuous recovery, terminal game over, late traffic."""
import os,json,subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
base=os.environ.get("BASE","http://127.0.0.1:3097")
out=Path(os.environ.get("AUDIT_OUT","/tmp/turn-continuous"));out.mkdir(parents=True,exist_ok=True)
fixture=json.loads(subprocess.check_output(["node","scripts/continuous_fixture.ts"],text=True))
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/tmp/chromium"),args=["--no-sandbox","--disable-dev-shm-usage"])
    ctx=browser.new_context(viewport={"width":1366,"height":768},reduced_motion="reduce")
    page=ctx.new_page();errors=[];page.on("pageerror",lambda e:errors.append(str(e)))
    page.goto(base)
    expect(page.get_by_test_id("race-objective")).to_contain_text("3 automatic retries")
    expect(page.get_by_test_id("hud-turn")).to_have_text("TURN 1/10")
    expect(page.get_by_test_id("hud-attempts")).to_have_text("3 LEFT")
    page.screenshot(path=str(out/"ready.png"))
    page.keyboard.down("ArrowLeft")
    page.get_by_test_id("launch-btn").click()
    expect(page.get_by_test_id("launch-btn")).to_have_count(0)
    expect(page.get_by_test_id("f1-gantry")).to_have_count(0)
    times=[]
    for n in [2,1,0]:
        expect(page.get_by_test_id("hud-attempts")).to_have_text(f"{n} LEFT",timeout=10000)
        assert page.get_by_test_id("summary-modal").count()==0
        assert page.get_by_test_id("incident-review").count()==0 and page.get_by_test_id("forensic-banner").count()==0
        times.append(float(page.get_by_test_id("hud-time").inner_text().strip("s")))
        if n==2:page.screenshot(path=str(out/"on-road-recovery.png"))
    assert times[0]<times[1]<times[2],times
    expect(page.get_by_test_id("summary-modal")).to_contain_text("Game over",timeout=10000)
    page.keyboard.up("ArrowLeft")
    expect(page.get_by_test_id("arcade-result-detail")).to_contain_text("Destination not reached")
    page.screenshot(path=str(out/"game-over.png"))
    page.get_by_role("button",name="PLAY AGAIN",exact=True).click()
    expect(page.get_by_test_id("hud-attempts")).to_have_text("3 LEFT")
    expect(page.get_by_test_id("launch-btn")).to_be_visible()
    # Real replay at 60 seconds shows traffic after P1; no simulated fake cars.
    page.goto(base+"/?pit="+fixture["pit"])
    expect(page.get_by_role("heading",name="You're the race engineer")).to_be_visible(timeout=15000)
    scrub=page.get_by_test_id("pit-scrub")
    scrub.fill(str(fixture["lateTick"]))
    expect(page.get_by_test_id("pit-replay-time")).to_contain_text("60.00")
    page.wait_for_timeout(180);page.screenshot(path=str(out/"late-traffic.png"))
    scrub.fill(str(fixture["firstRecoveryTick"]));page.wait_for_timeout(180)
    page.screenshot(path=str(out/"late-recovery.png"))
    # Legacy v6 link restores its original track/rules/session.
    page.goto(base)
    page.evaluate("""date=>{const key='daily-endurance:'+date;localStorage.setItem('turn-one-session-v1:'+key,JSON.stringify({modeKey:key,attempts:[{attemptNumber:1,won:false,position:16,time:0,maxS:0,segmentsReached:0,crashMessage:'Run interrupted (try used)'}],unlockedChalkS:0,bestS:0,bestPath:[],completed:false,won:false}));}""",fixture["oldDate"])
    page.goto(base+"/?ghost="+fixture["oldGhost"])
    expect(page.get_by_test_id("hud-attempts")).to_have_text("TRY 2/6")
    expect(page.get_by_test_id("race-objective")).to_contain_text("5 of 6 tries left")
    # Mobile tap and actual touch steering; not keyboard emulation.
    mobile=browser.new_context(viewport={"width":390,"height":844},device_scale_factor=2,is_mobile=True,has_touch=True,reduced_motion="reduce").new_page()
    mobile.on("pageerror",lambda e:errors.append(str(e)))
    mobile.goto(base);expect(mobile.get_by_test_id("hud-attempts")).to_have_text("3 LEFT")
    mobile.get_by_test_id("launch-btn").tap()
    loc=mobile.get_by_role("button",name="Steer Left",exact=True);r=loc.bounding_box()
    assert r and r["height"]>=44
    cdp=mobile.context.new_cdp_session(mobile)
    cdp.send("Input.dispatchTouchEvent",{"type":"touchStart","touchPoints":[{"x":r["x"]+r["width"]/2,"y":r["y"]+r["height"]/2}]})
    expect(mobile.get_by_test_id("hud-attempts")).to_have_text("2 LEFT",timeout=10000)
    cdp.send("Input.dispatchTouchEvent",{"type":"touchEnd","touchPoints":[]})
    assert mobile.get_by_test_id("summary-modal").count()==0
    mobile.screenshot(path=str(out/"mobile-recovery.png"))
    assert not errors,errors
    result={"three_recoveries_then_game_over":True,"no_midrace_modals_or_gantry":True,"time_keeps_advancing":times,"play_again_reset":True,"late_traffic_replay_seconds":60,"legacy_v6_session":True,"mobile_touch":True,"page_errors":errors}
    (out/"continuous-browser-results.json").write_text(json.dumps(result,indent=2)+"\n");print(json.dumps(result));browser.close()
