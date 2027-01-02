"""Exercise the production UI with deterministic keyboard events across one whole race."""
import json,os,subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright,expect

BASE=os.environ.get("BASE","http://127.0.0.1:3097")
OUT=Path(os.environ.get("AUDIT_OUT","/tmp/turn-progressive"));OUT.mkdir(parents=True,exist_ok=True)
fixture=json.loads(subprocess.check_output(["node","scripts/progressive_fixture.ts"],text=True))
# This is a browser-only clock driver, not a test hook or alternative game engine.
CLOCK="""
(() => {
  const native=window.requestAnimationFrame.bind(window);
  const fillText=CanvasRenderingContext2D.prototype.fillText;
  window.__canvasCues=[];
  CanvasRenderingContext2D.prototype.fillText=function(text,...args){
    if(typeof text==="string"&&(text.startsWith("GAP ")||text==="HUNTER"))window.__canvasCues.push(text);
    return fillText.call(this,text,...args);
  };
  let manual=false, seq=0, time=performance.now(), pending=new Map(), held=0;
  window.requestAnimationFrame=cb=>{
    const id=++seq;pending.set(id,cb);
    if(!manual)native(now=>{if(!manual&&pending.has(id)){pending.delete(id);time=now;cb(now)}});
    return id
  };
  window.cancelAnimationFrame=id=>pending.delete(id);
  window.__manual=()=>{manual=true;};
  window.__drive=async inputs=>{
    for(let i=0;i<inputs.length;i++){
      const bits=inputs[i];
      for(const [bit,key] of [[1,"ArrowLeft"],[2,"ArrowRight"],[4,"ArrowDown"]]){
        if(Boolean(bits&bit)!==Boolean(held&bit)){
          window.dispatchEvent(new KeyboardEvent(bits&bit?"keydown":"keyup",{key,cancelable:true}));
        }
      }
      held=bits;time+=1000/60+0.000001;
      window.__canvasCues=[];
      const callbacks=[...pending.values()];pending.clear();callbacks.forEach(cb=>cb(time));
      if(i%30===29)await new Promise(r=>setTimeout(r,0));
    }
    await new Promise(r=>setTimeout(r,30));
  };
})();
"""
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/tmp/chromium"),args=["--no-sandbox","--disable-dev-shm-usage"])
    errors=[]
    def start(data):
        page=browser.new_page(viewport={"width":1366,"height":768},device_scale_factor=1,reduced_motion="reduce")
        page.on("pageerror",lambda e:errors.append(str(e)))
        page.add_init_script(CLOCK)
        page.goto(BASE+data["link"])
        expect(page.get_by_test_id("challenger-badge")).to_be_visible(timeout=15000)
        page.get_by_role("button",name="Clear challenger ghost").click()
        expect(page.get_by_test_id("hud-level")).to_have_text("LEVEL 1/3 · LEARN")
        page.wait_for_timeout(150)
        page.evaluate("window.__manual()")
        page.evaluate("window.__drive([0])")
        page.evaluate("document.querySelector('[data-testid=launch-btn]').click()")
        expect(page.get_by_test_id("launch-btn")).to_have_count(0)
        return page
    page=start(fixture)
    cursor=0
    for level,tick in enumerate(fixture["marks"],1):
        page.evaluate("inputs=>window.__drive(inputs)",fixture["inputs"][cursor:tick])
        cursor=tick
        expect(page.get_by_test_id("hud-level")).to_contain_text(f"LEVEL {level}/3")
        expect(page.get_by_test_id("hud-attempts")).to_have_text("2 LEFT")
        assert page.get_by_test_id("summary-modal").count()==0
        assert page.get_by_test_id("f1-gantry").count()==0
        assert page.get_by_test_id("forensic-banner").count()==0
        page.screenshot(path=str(OUT/f"level-{level}.png"),animations="disabled")
    page.evaluate("inputs=>window.__drive(inputs)",fixture["inputs"][cursor:]+[0]*6)
    expect(page.get_by_test_id("summary-modal")).to_contain_text("Destination reached")
    expect(page.get_by_test_id("arcade-result-detail")).to_contain_text("2/3 retries left")
    expect(page.get_by_test_id("share-card-preview")).to_contain_text(f"{fixture['time']:.2f}s")
    page.screenshot(path=str(OUT/"finish.png"))
    wet=start(fixture["wet"])
    wet.evaluate("inputs=>window.__drive(inputs)",fixture["wet"]["inputs"])
    wet.screenshot(path=str(OUT/"wet.png"))
    duel=start(fixture["duel"])
    cursor=0
    for title,tick,position,cue in [
        ("hunter-first",3290,1,"HUNTER"),
        ("hunter-leads",3330,2,"HUNTER"),
        ("gap-narrow",3558,2,"GAP NARROW"),
        ("gap-open",3626,2,"GAP OPEN"),
        ("hunter-repassed",3705,1,"HUNTER"),
    ]:
        duel.evaluate("inputs=>window.__drive(inputs)",fixture["duel"]["inputs"][cursor:tick])
        cursor=tick
        expect(duel.get_by_test_id("hud-position")).to_contain_text(f"POSITION {position}/16")
        expect(duel.get_by_test_id("hud-hunter")).to_contain_text("HUNTER #1")
        expect(duel.get_by_test_id("hud-attempts")).to_have_text("3 LEFT")
        assert duel.get_by_test_id("summary-modal").count()==0
        assert duel.get_by_test_id("forensic-banner").count()==0
        assert cue in duel.evaluate("window.__canvasCues"),(title,duel.evaluate("window.__canvasCues"))
        duel.screenshot(path=str(OUT/f"{title}.png"),animations="disabled")
    duel.evaluate("inputs=>window.__drive(inputs)",fixture["duel"]["inputs"][cursor:]+[0]*6)
    expect(duel.get_by_test_id("summary-modal")).to_contain_text("Finished P1")
    expect(duel.get_by_test_id("arcade-result-detail")).to_contain_text("3/3 retries left")
    expect(duel.get_by_test_id("share-card-preview")).to_contain_text(f"{fixture['duel']['time']:.2f}s")
    duel.screenshot(path=str(OUT/"duel-finish.png"))
    assert not errors,errors
    print(json.dumps({"three_levels_in_actual_production_ui":True,"same_retry_budget":True,"finished_time":fixture["time"],"no_mid_race_interruptions":True,"moving_gap_canvas_cues":True,"hunter_lead_changed_and_reclaimed":True,"page_errors":errors}))
    browser.close()
