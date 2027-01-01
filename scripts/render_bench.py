"""Short desktop quality comparison using the paired render_audit.mjs servers.
Run CHROMIUM_PATH=/path/to/chromium python scripts/render_bench.py.
"""
import json, os, statistics
from pathlib import Path
from playwright.sync_api import sync_playwright

def summarize(samples):
    samples=sorted(samples)
    return {"median_ms":round(statistics.median(samples),2),
            "p95_ms":round(samples[int(.95*(len(samples)-1))],2),
            "over_20ms":sum(v>20 for v in samples),"n":len(samples)}

out=Path(os.environ.get("AUDIT_OUT","/tmp/turn-one-captures"))
out.mkdir(parents=True,exist_ok=True)
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/usr/bin/google-chrome"),args=["--no-sandbox","--disable-dev-shm-usage"])
    page=browser.new_page(viewport={"width":1366,"height":768})
    info=browser.new_browser_cdp_session().send("SystemInfo.getInfo")["gpu"]
    results={"renderer":info["auxAttributes"].get("glRenderer"),"canvas_status":info.get("featureStatus",{}).get("2d_canvas"),"tracks":{}}
    for track in ["monza-t1","singapore-wet"]:
        entries={}
        for version,port,quality in [("before",4171,"high"),("after",4172,"high"),("after-balanced",4172,"balanced"),("after-low",4172,"low")]:
            page.goto(f"http://127.0.0.1:{port}")
            page.wait_for_function("window.ready")
            cold=page.evaluate("([t,q])=>reset(t,{quality:q,chalk:true})",[track,quality])
            page.evaluate("advance(80)")
            page.screenshot(path=str(out/f"final-{version}-{track}.png"))
            run=page.evaluate("bench(120)")
            session=page.context.new_cdp_session(page)
            session.send("Performance.enable")
            metrics={x["name"]:x["value"] for x in session.send("Performance.getMetrics")["metrics"]}
            session.detach()
            entries[version]={"first_frame_ms":round(cold,2),"cpu_step_and_submit":summarize(run["durations"]),
                "raf_spacing":summarize(run["intervals"][2:]),"state":run["state"],"js_heap_used_bytes":metrics.get("JSHeapUsedSize")}
        assert all(x["state"]==entries["before"]["state"] for x in entries.values()),entries
        results["tracks"][track]=entries
    browser.close()
(out/"final-perf.json").write_text(json.dumps(results,indent=2))
print(json.dumps(results,indent=2))
