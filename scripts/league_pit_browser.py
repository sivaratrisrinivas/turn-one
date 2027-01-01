"""Browser acceptance: League unlocks, Second Chance isolation, Pit Wall round-trip.
Run with the production server on port 3097 and CHROMIUM_PATH set.
"""
import os,json,subprocess
from pathlib import Path
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright,expect

BASE=os.environ.get("BASE","http://127.0.0.1:3097")
OUT=Path(os.environ.get("AUDIT_OUT","/tmp/turn-league"))
OUT.mkdir(parents=True,exist_ok=True)
fixtures=json.loads(subprocess.check_output(["node","scripts/league_fixture.ts"],text=True))
def snap(page,name):page.screenshot(path=str(OUT/name))
def league_session(page,i=0):
    return page.evaluate("(i)=>localStorage.getItem('turn-one-session-v1:league:'+i)",i)
def state(page):return page.evaluate("()=>localStorage.getItem('turn-one-rival-league-v1')")

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/usr/bin/google-chrome"),args=["--no-sandbox","--disable-dev-shm-usage"])
    player=browser.new_context(viewport={"width":1366,"height":768},reduced_motion="reduce")
    coach=browser.new_context(viewport={"width":1280,"height":800},reduced_motion="reduce")
    errors=[]
    page=player.new_page();page.on("pageerror",lambda e:errors.append(str(e)))
    page.goto(BASE)
    page.get_by_test_id("league-btn").click()
    expect(page.get_by_test_id("league-chapter-0")).to_be_enabled()
    for i in range(1,5):expect(page.get_by_test_id(f"league-chapter-{i}")).to_be_disabled()
    snap(page,"league-locked.png")
    page.get_by_test_id("league-chapter-0").click()
    expect(page.get_by_test_id("league-lesson")).to_contain_text("The Brake Checker")
    # An actual failed ranked run.
    page.keyboard.down("ArrowLeft")
    page.get_by_test_id("launch-btn").click()
    expect(page.get_by_test_id("f1-gantry")).to_be_hidden(timeout=6000)
    expect(page.get_by_test_id("forensic-banner")).to_be_visible(timeout=8000)
    page.keyboard.up("ArrowLeft")
    expect(page.get_by_test_id("hud-attempts")).to_have_text("5 LEFT")
    raw=league_session(page);assert len(json.loads(raw)["attempts"])==1
    snap(page,"league-crash.png")
    # Actual rewind drill from this recorded failure. No steering holds a different line.
    page.get_by_test_id("second-chance-btn").click()
    expect(page.get_by_test_id("second-chance-modal")).to_be_visible()
    snap(page,"second-chance-ready.png")
    page.get_by_test_id("isolated-start").click()
    expect(page.get_by_test_id("isolated-outcome")).to_have_text("YOU BEAT THE MISTAKE!",timeout=8000)
    snap(page,"second-chance-success.png")
    page.get_by_test_id("isolated-return").click()
    assert league_session(page)==raw
    assert state(page) is None
    expect(page.get_by_test_id("hud-attempts")).to_have_text("5 LEFT")
    # Send the failed run to a distinct, fresh browser context; one replaceable annotation.
    page.get_by_test_id("pit-wall-btn").click()
    request=page.get_by_test_id("pit-request-link").input_value()
    coach_page=coach.new_page();coach_page.on("pageerror",lambda e:errors.append(str(e)))
    coach_page.goto(request)
    expect(coach_page.get_by_role("heading",name="You're the race engineer")).to_be_visible()
    scrub=coach_page.get_by_test_id("pit-scrub")
    scrub.focus();scrub.press("Home")
    for _ in range(10):scrub.press("ArrowRight")
    coach_page.get_by_test_id("pit-mark-left").click()
    coach_page.get_by_test_id("pit-mark-brake").click()
    advice=coach_page.get_by_test_id("pit-advice-link").input_value()
    qs=parse_qs(urlparse(advice).query)
    assert len(qs["mark"])==1 and qs["mark"][0].endswith(".brake")
    snap(coach_page,"pit-engineer.png")
    received=player.new_page();received.on("pageerror",lambda e:errors.append(str(e)))
    received.goto(advice)
    expect(received.get_by_test_id("pit-coach-note")).to_contain_text("BRAKE HERE")
    snap(received,"pit-advice.png")
    received.get_by_test_id("isolated-start").click()
    received.wait_for_timeout(600)
    received.keyboard.down("ArrowRight")
    expect(received.get_by_test_id("pit-result-link")).to_be_visible(timeout=10000)
    received.keyboard.up("ArrowRight")
    result=received.get_by_test_id("pit-result-link").input_value()
    assert parse_qs(urlparse(result).query).get("result")
    assert league_session(received)==raw
    assert state(received) is None
    coach_page.goto(result)
    expect(coach_page.get_by_test_id("pit-comparison")).to_be_visible()
    snap(coach_page,"pit-comparison.png")

    # Recovery of real winning recordings; exercise chapter progression without faking human skill.
    page.goto(BASE)
    page.get_by_test_id("league-btn").click()
    for i,fixture in enumerate(fixtures):
        page.evaluate("([i,f])=>localStorage.setItem('turn-one-session-v1:league:'+i,JSON.stringify(f))",[i,fixture])
        expect(page.get_by_test_id(f"league-chapter-{i}")).to_be_enabled()
        page.get_by_test_id(f"league-chapter-{i}").click()
        expect(page.get_by_test_id("summary-modal")).to_contain_text("Finished first")
        expect(page.get_by_test_id("league-win")).to_be_visible()
        progress=json.loads(state(page))
        assert len(progress)==i+1
        if i<4:expect(page.get_by_test_id("next-league-chapter")).to_be_visible()
        page.get_by_test_id("summary-modal").get_by_role("button",name="LEAGUE",exact=True).click()
    expect(page.get_by_test_id("league-champion")).to_be_visible()
    snap(page,"league-champion.png")
    # Touch layout and isolated playback work without changing the base session.
    mobile=browser.new_context(viewport={"width":390,"height":844},device_scale_factor=2,is_mobile=True,has_touch=True,reduced_motion="reduce").new_page()
    mobile.on("pageerror",lambda e:errors.append(str(e)))
    mobile.goto(advice)
    expect(mobile.get_by_test_id("isolated-start")).to_be_visible()
    snap(mobile,"mobile-coached.png")
    mobile.get_by_test_id("isolated-start").tap()
    loc=mobile.get_by_role("button",name="Practice left")
    r=loc.bounding_box();assert r["height"]>=44 and r["x"]>=0 and r["x"]+r["width"]<=390
    cdp=mobile.context.new_cdp_session(mobile)
    cdp.send("Input.dispatchTouchEvent",{"type":"touchStart","touchPoints":[{"x":r["x"]+r["width"]/2,"y":r["y"]+r["height"]/2}]})
    expect(mobile.get_by_test_id("pit-result-link")).to_be_visible(timeout=10000)
    cdp.send("Input.dispatchTouchEvent",{"type":"touchEnd","touchPoints":[]})
    assert not errors,errors
    results={"league_initial_locks":True,"league_recovered_real_wins":5,"second_chance_live_success":True,
             "ranked_attempts_after_training":1,"one_advice_marker":True,"pit_round_trip_separate_contexts":True,
             "coached_run_ranked_session_unchanged":True,"mobile_touch":True,"page_errors":errors}
    (OUT/"league-browser-results.json").write_text(json.dumps(results,indent=2))
    print(json.dumps(results))
    browser.close()
