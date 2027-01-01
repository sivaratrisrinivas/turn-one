"""Production browser checks for reactive tells, v5 playback and legacy session continuity."""
import os, json, subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
base=os.environ.get("BASE","http://127.0.0.1:3097")
out=Path(os.environ.get("AUDIT_OUT","/tmp/turn-reactive"));out.mkdir(parents=True,exist_ok=True)
fixture=json.loads(subprocess.check_output(["node","scripts/reactive_fixture.ts"],text=True))
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/tmp/chromium"),args=["--no-sandbox","--disable-dev-shm-usage"])
    ctx=browser.new_context(viewport={"width":1366,"height":768},reduced_motion="reduce")
    page=ctx.new_page();errors=[]
    page.on("pageerror",lambda error:errors.append(str(error)))
    page.goto(base)
    expect(page.get_by_test_id("reactive-hint")).to_be_visible()
    expect(page.get_by_test_id("hud-attempts")).to_have_text("TRY 1/6")
    page.screenshot(path=str(out/"daily-ready.png"))
    # Actual keyboard crash still spends precisely one attempt. No additional control.
    page.keyboard.down("ArrowLeft");page.get_by_test_id("launch-btn").click()
    expect(page.get_by_test_id("forensic-banner")).to_be_visible(timeout=9000)
    page.keyboard.up("ArrowLeft")
    expect(page.get_by_test_id("hud-attempts")).to_have_text("5 LEFT")
    # Real recorded brake-wave failure, replayed using the ordinary Pit Wall slider.
    coach=browser.new_context(viewport={"width":1366,"height":768},reduced_motion="reduce").new_page()
    coach.on("pageerror",lambda error:errors.append(str(error)))
    coach.goto(base+"/?pit="+fixture["pit"])
    expect(coach.get_by_role("heading",name="You're the race engineer")).to_be_visible()
    scrub=coach.get_by_test_id("pit-scrub")
    scrub.fill(str(fixture["move"]["startTick"]))
    expect(coach.get_by_test_id("pit-replay-time")).to_contain_text(f'{fixture["move"]["startTick"]/60:.2f}')
    coach.wait_for_timeout(150);coach.screenshot(path=str(out/"defend-tell.png"))
    scrub.fill(str(fixture["tick"]))
    expect(coach.get_by_test_id("pit-replay-time")).to_contain_text(f'{fixture["tick"]/60:.2f}')
    coach.wait_for_timeout(150);coach.screenshot(path=str(out/"brake-wave.png"))
    # Existing daily run must stay on v3 if already played today.
    legacy=browser.new_context(viewport={"width":1366,"height":768},reduced_motion="reduce").new_page()
    legacy.on("pageerror",lambda error:errors.append(str(error)))
    legacy.goto(base)
    legacy.evaluate("""()=>{
      localStorage.clear();
      const d=new Date(),date=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
      const key='daily-three-turn:'+date;
      if(!localStorage.getItem('turn-one-session-v1:'+key))localStorage.setItem('turn-one-session-v1:'+key,JSON.stringify({modeKey:key,attempts:[{attemptNumber:1,won:false,position:16,time:0,maxS:0,segmentsReached:0,crashMessage:'Run interrupted (try used)'}],unlockedChalkS:0,bestS:0,bestPath:[],completed:false,won:false}));
    }""")
    legacy.reload()
    expect(legacy.get_by_test_id("hud-attempts")).to_have_text("TRY 2/6")
    expect(legacy.get_by_test_id("reactive-hint")).to_have_count(0)
    assert not errors,errors
    result={"new_daily_hint":True,"actual_crash_spent_one_try":True,"v5_pit_replay":True,"legacy_daily_retains_attempt":True,"page_errors":errors}
    (out/"reactive-browser-results.json").write_text(json.dumps(result,indent=2)+"\n");print(json.dumps(result))
    browser.close()
