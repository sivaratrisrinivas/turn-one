"""Record matched state captures and frame timing from the actual Canvas renderer.
Requires Playwright for Python and Chromium; two render_audit.mjs instances on ports 4171/4172.
No benchmark instrumentation is shipped in the game.
"""
import json, os, statistics
from pathlib import Path
from playwright.sync_api import sync_playwright

out=Path(os.environ.get("AUDIT_OUT","/tmp/turn-one-captures"))
out.mkdir(parents=True,exist_ok=True)
tracks=["monza-t1","singapore-wet","monaco-sainte-devote","red-bull-crest"]
results={}
def summary(samples):
    samples=sorted(samples)
    return {"median_ms":round(statistics.median(samples),2),"p95_ms":round(samples[int(.95*(len(samples)-1))],2),"over_20ms":sum(x>20 for x in samples),"max_ms":round(max(samples),2)}

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/tmp/chromium"),args=["--no-sandbox","--disable-dev-shm-usage"])
    states={}
    info=browser.new_browser_cdp_session().send("SystemInfo.getInfo");
    gpu=info.get("gpu",{});
    device_info={"devices":gpu.get("devices"),"renderer":gpu.get("auxAttributes",{}).get("glRenderer"),"features":gpu.get("featureStatus")}
    page=browser.new_page(viewport={"width":1366,"height":768})
    for version,port in [("before",4171),("after",4172)]:
        errors=[]
        page.on("pageerror",lambda err:errors.append(str(err)))
        page.goto(f"http://127.0.0.1:{port}")
        page.wait_for_function("window.ready")
        results[version]={}
        for track in tracks:
            elapsed=page.evaluate("track=>reset(track,{chalk:true})",track)
            data=[]
            for i,delta in enumerate([0,40,120,120,120]):
                state=page.evaluate("n=>advance(n)",delta)
                data.append(state)
                page.screenshot(path=str(out/f"{version}-{track}-{i}.png"))
            if version=="before": states[track]=data
            else: assert states[track]==data,(track,states[track],data)
            results[version][track]={"reset_and_first_frame_ms":round(elapsed,2),"states":data}
        for track in ["monza-t1","singapore-wet"]:
            page.evaluate("track=>reset(track,{chalk:true})",track)
            result=page.evaluate("bench(240)")
            results[version][track]["bench"]={"draw_and_step":summary(result["durations"]), "raf_interval":summary(result["intervals"][2:]), "end":result["state"]}
        if version=="after":
            page.set_viewport_size({"width":390,"height":700})
            for quality in ["high","balanced","low"]:
                page.evaluate("q=>reset('singapore-wet',{quality:q,reduced:true, chalk:true})",quality)
                page.evaluate("advance(165)")
                page.screenshot(path=str(out/f"mobile-{quality}.png"))
                result=page.evaluate("bench(120)")
                results[version][f"mobile-{quality}"]={"draw_and_step":summary(result["durations"]),"raf_interval":summary(result["intervals"][2:])}
        metrics=page.context.new_cdp_session(page);metrics.send("Performance.enable");values={x["name"]:x["value"] for x in metrics.send("Performance.getMetrics")["metrics"]};results[version]["heap"]={k:values.get(k) for k in ["JSHeapUsedSize","JSHeapTotalSize"]}
        assert not errors,errors
    browser.close()
(out/"render-results.json").write_text(json.dumps({"environment":device_info,"results":results},indent=2))
print(json.dumps({v:{k:{"cold_ms":x.get("reset_and_first_frame_ms"),"bench":x.get("bench",x if k.startswith("mobile") else None)} for k,x in rows.items()} for v,rows in results.items()},indent=2))
