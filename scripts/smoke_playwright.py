import json, time, os
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE", "http://127.0.0.1:3097")
VALID_GHOST = "AjceoAC08PDwsPLy8rLw8PCw"

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path=os.environ.get("CHROMIUM_PATH", "/usr/bin/google-chrome"), args=["--no-sandbox", "--disable-dev-shm-usage"])
    page = browser.new_page(viewport={"width": 1280, "height": 800})
    console_errors = []
    page_errors = []
    page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
    page.on("pageerror", lambda err: page_errors.append(str(err)))

    # 1. Corrupt ?ghost=!!!bad degrades gracefully
    resp = page.goto(f"{BASE}/?ghost=!!!bad", wait_until="networkidle")
    assert resp and resp.status == 200
    assert "noindex" in resp.headers.get("x-robots-tag", "")
    assert page.get_by_test_id("challenger-badge").count() == 0

    # 2. Open 12-Circuit Night World Tour modal & verify all 12 circuits
    page.get_by_test_id("tour-btn").click()
    tour = page.get_by_test_id("championship-modal")
    tour.wait_for(state="visible", timeout=3000)
    assert "12 CIRCUITS" in tour.inner_text()
    assert "MEDALS" in tour.inner_text()
    assert tour.locator('[data-testid^="tour-circuit-"]').count() == 12
    page.screenshot(path="/tmp/turn-one-v4-tour.png")

    # 3. Select Monaco Sainte Devote, trigger 5-Red-Lights gantry, capture lights, then crash into street wall
    page.get_by_test_id("tour-circuit-monaco-sainte-devote").click()
    page.get_by_role("heading",name="Monaco Sainte Dévote").wait_for()
    page.keyboard.down("ArrowLeft")
    page.get_by_test_id("launch-btn").click()
    gantry = page.get_by_test_id("f1-gantry")
    gantry.wait_for(state="visible", timeout=3000)
    time.sleep(0.32)
    page.screenshot(path="/tmp/turn-one-v4-lights.png")

    # Left was held before launching: independent of screenshot or scheduler latency.
    banner = page.get_by_test_id("forensic-banner")
    banner.wait_for(state="visible", timeout=5000)
    page.keyboard.up("ArrowLeft")
    assert "SAINTE DÉVOTE STREET WALL" in banner.inner_text().upper(), f"Bad wall banner: {banner.inner_text()}"

    # 4. Valid v2 ?ghost=... auto-loads Las Vegas Strip + vs. 7.84s Ghost badge
    resp2 = page.goto(f"{BASE}/?ghost={VALID_GHOST}", wait_until="networkidle")
    assert resp2 and resp2.status == 200
    badge = page.get_by_test_id("challenger-badge")
    badge.wait_for(state="visible", timeout=3000)
    assert "vs. 7.84s Ghost" in badge.inner_text()

    # 5. Seed a multi-attempt completed session on Monza and verify Timing Sheet + Swarm Replay + Save 8s Clip
    page.evaluate("""() => {
      const key = "turn-one-session-v1:practice:monza-t1";
      localStorage.setItem(key, JSON.stringify({
        modeKey: "practice:monza-t1",
        attempts: [
          {
            attemptNumber: 1,
            won: false,
            position: 14,
            time: 1.1,
            maxS: 72,
            segmentsReached: 0,
            crashMessage: "Clipped the left track barrier at 1.1s",
            rleInputs: "8RERE",
            launchQuality: "normal",
            crashScar: { attemptNumber: 1, x: -9.5, y: -72, heading: -1.7, skidTrail: [{x:-8.2,y:-60,heading:-1.65},{x:-9.5,y:-72,heading:-1.7}] },
            nearMissCount: 0
          },
          {
            attemptNumber: 2,
            won: true,
            position: 1,
            time: 7.72,
            maxS: 470,
            segmentsReached: 6,
            crashMessage: null,
            rleInputs: "8AAA8AAA8AAA",
            launchQuality: "perfect",
            crashScar: null,
            nearMissCount: 4,
            closestShaveMeters: 0.14,
            closestShaveCarId: 7
          }
        ],
        unlockedChalkS: 470,
        bestS: 470,
        bestPath: [],
        completed: true,
        won: true
      }));
    }""")
    page.get_by_test_id("tour-btn").click()
    page.get_by_test_id("tour-circuit-monza-t1").click()
    page.get_by_test_id("summary-modal").wait_for(state="visible", timeout=3000)
    page.get_by_test_id("open-swarm-btn").click()

    swarm = page.get_by_test_id("swarm-replay-modal")
    swarm.wait_for(state="visible", timeout=3000)
    time.sleep(0.35)
    # Test 1.0x -> 0.5x SLOW-MO toggle & Save 8s Clip button presence
    spd_btn = page.get_by_test_id("swarm-speed-btn")
    assert "1.0×" in spd_btn.inner_text()
    spd_btn.click()
    assert "0.5× SLOW-MO" in spd_btn.inner_text()
    assert page.get_by_test_id("save-clip-btn").is_visible()
    page.screenshot(path="/tmp/turn-one-v4-swarm.png")

    assert len(console_errors) == 0, f"Console errors: {console_errors}"
    assert len(page_errors) == 0, f"Page errors: {page_errors}"

    print(json.dumps({
        "ok": True,
        "circuits_in_tour": 12,
        "console_errors": len(console_errors),
        "page_errors": len(page_errors),
    }))
    browser.close()
