"""Production UI smoke for the full-length daily and late-race shared recordings."""
import os,json,subprocess
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
base=os.environ.get("BASE","http://127.0.0.1:3097")
out=Path(os.environ.get("AUDIT_OUT","/tmp/turn-grand"));out.mkdir(parents=True,exist_ok=True)
fixture=json.loads(subprocess.check_output(["node","scripts/grand_fixture.ts"],text=True))
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/tmp/chromium"),args=["--no-sandbox","--disable-dev-shm-usage"])
    ctx=browser.new_context(viewport={"width":1366,"height":768},reduced_motion="reduce")
    page=ctx.new_page();errors=[];page.on("pageerror",lambda e:errors.append(str(e)))
    page.goto(base+"/?ghost="+fixture["ghost"])
    expect(page.get_by_test_id("hud-turn")).to_have_text("TURN 1/10")
    expect(page.get_by_test_id("race-objective")).to_contain_text("10 linked turns.")
    expect(page.get_by_test_id("hud-attempts")).to_have_text("TRY 1/6")
    page.screenshot(path=str(out/"grand-ready.png"))
    # Actual full-length race link on the same engine/controls.
    page.goto(base+"/?ghost="+fixture["ghost"])
    expect(page.get_by_test_id("challenger-badge")).to_contain_text(f'{fixture["winSeconds"]:.2f}s')
    expect(page.get_by_test_id("hud-turn")).to_have_text("TURN 1/10")
    page.screenshot(path=str(out/"grand-challenge.png"))
    # Result contains both actual recordings; lengthy links are client-side fragments.
    parsed=urlparse(fixture["result"]);assert parsed.fragment and not parsed.query
    page.goto(base+"/#"+parsed.fragment)
    expect(page.get_by_test_id("pit-comparison")).to_be_visible(timeout=20000)
    scrub=page.get_by_test_id("pit-scrub")
    scrub.fill(str(fixture["lateTick"]))
    expect(page.get_by_test_id("pit-replay-time")).to_contain_text("59.00")
    page.wait_for_timeout(250)
    page.screenshot(path=str(out/"grand-late-race.png"))
    scrub.press("End")
    expect(page.get_by_test_id("pit-replay-time")).to_contain_text(f'{fixture["winSeconds"]:.2f}')
    page.wait_for_timeout(250)
    page.screenshot(path=str(out/"grand-finish.png"))
    assert not errors,errors
    result={"daily_ten_turns":True,"six_attempts":True,"winning_ghost_seconds":fixture["winSeconds"],
            "failed_recording_seconds":fixture["failSeconds"],"fragment_comparison_valid":True,"late_replay_seconds":59,"page_errors":errors}
    (out/"grand-browser-results.json").write_text(json.dumps(result,indent=2)+"\n")
    print(json.dumps(result));browser.close()
