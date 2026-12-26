import json, time
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:3096"
VALID_GHOST = "AQMeoAC08PDwsPLy8rLw8PCw"

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path="/usr/bin/google-chrome")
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
    page.screenshot(path="/tmp/turn-one-v3-launch.png")

    # 2. Valid ?ghost=... auto-loads Hairpin Squeeze and displays vs. 7.84s Ghost badge
    resp2 = page.goto(f"{BASE}/?ghost={VALID_GHOST}", wait_until="networkidle")
    assert resp2 and resp2.status == 200
    badge = page.get_by_test_id("challenger-badge")
    badge.wait_for(state="visible", timeout=3000)
    assert "vs. 7.84s Ghost" in badge.inner_text()

    # 3. Crash twice so scars (X1, X2) + ghosts (#1, #2) + telemetry vectors unlock
    page.get_by_test_id("launch-btn").click()
    page.keyboard.down("ArrowLeft")
    page.get_by_test_id("forensic-banner").wait_for(state="visible", timeout=5000)
    page.keyboard.up("ArrowLeft")
    page.screenshot(path="/tmp/turn-one-v3-crash.png")

    page.get_by_test_id("next-attempt-btn").click()
    page.keyboard.down("ArrowRight")
    page.get_by_test_id("forensic-banner").wait_for(state="visible", timeout=5000)
    page.keyboard.up("ArrowRight")

    # Launch Attempt 3: mid-run with headlights, floodlights, X1/X2 scars, #1/#2 phosphor-green ghosts, cyan challenger ghost & delta pill
    page.get_by_test_id("next-attempt-btn").click()
    time.sleep(0.55)
    page.screenshot(path="/tmp/turn-one-v3-midrun.png")

    # Verify Ghosts toggle
    toggle = page.get_by_test_id("ghosts-toggle-btn")
    assert "GHOSTS: ON" in toggle.inner_text()
    toggle.click()
    assert "GHOSTS: OFF" in toggle.inner_text()
    toggle.click()
    assert "GHOSTS: ON" in toggle.inner_text()

    # Switch across all 4 modes
    for mode_label in ["MONZA", "HAIRPIN", "RAINY", "DAILY"]:
        page.get_by_role("button", name=mode_label, exact=True).click()
        time.sleep(0.12)
        assert page.get_by_test_id("game-canvas").is_visible()

    # Verify Win/Share Telemetry Ticket Modal
    page.evaluate("""() => {
      const key = "turn-one-session-v1:practice:monza-t1";
      localStorage.setItem(key, JSON.stringify({
        modeKey: "practice:monza-t1",
        attempts: [{
          attemptNumber: 1,
          won: true,
          position: 1,
          time: 7.72,
          maxS: 470,
          segmentsReached: 6,
          crashMessage: null,
          rleInputs: "8AAA",
          crashScar: null,
          nearMissCount: 4,
          closestShaveMeters: 0.14,
          closestShaveCarId: 7
        }],
        unlockedChalkS: 470,
        bestS: 470,
        bestPath: [],
        completed: true,
        won: true
      }));
    }""")
    page.get_by_role("button", name="MONZA", exact=True).click()
    page.get_by_test_id("summary-modal").wait_for(state="visible", timeout=3000)
    assert page.get_by_test_id("copy-share-btn").is_visible()
    assert page.get_by_test_id("copy-challenge-btn").is_visible()
    assert "4 near-misses" in page.get_by_test_id("nearmiss-summary").inner_text()
    page.screenshot(path="/tmp/turn-one-v3-win.png")

    assert len(console_errors) == 0, f"Console errors: {console_errors}"
    assert len(page_errors) == 0, f"Page errors: {page_errors}"

    print(json.dumps({
        "ok": True,
        "console_errors": len(console_errors),
        "page_errors": len(page_errors),
    }))
    browser.close()
