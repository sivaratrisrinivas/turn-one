import json, sys, time
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:3095"
VALID_GHOST = "AQMeoAC08PDwsPLy8rLw8PCw"

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path="/usr/bin/google-chrome")
    page = browser.new_page(viewport={"width": 1280, "height": 800})
    console_errors = []
    page_errors = []
    page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
    page.on("pageerror", lambda err: page_errors.append(str(err)))

    # 1. Corrupt ?ghost=!!!bad degrades gracefully with zero errors
    resp = page.goto(f"{BASE}/?ghost=!!!bad", wait_until="networkidle")
    assert resp and resp.status == 200
    assert "noindex" in resp.headers.get("x-robots-tag", "")
    assert page.get_by_test_id("challenger-badge").count() == 0, "Corrupt ghost should not show badge"

    # 2. Valid ?ghost=... auto-loads exact seed and shows vs. 7.84s Ghost HUD badge
    resp2 = page.goto(f"{BASE}/?ghost={VALID_GHOST}", wait_until="networkidle")
    assert resp2 and resp2.status == 200
    badge = page.get_by_test_id("challenger-badge")
    badge.wait_for(state="visible", timeout=3000)
    badge_text = badge.inner_text()
    assert "vs. 7.84s Ghost" in badge_text, f"Unexpected badge text: {badge_text}"

    # 3. Crash twice so crash scars + multi-attempt ghosts are saved and replayed on Attempt 3
    page.get_by_test_id("launch-btn").click()
    page.keyboard.down("ArrowLeft")
    page.get_by_test_id("forensic-banner").wait_for(state="visible", timeout=5000)
    page.keyboard.up("ArrowLeft")

    page.get_by_test_id("next-attempt-btn").click()
    page.keyboard.down("ArrowRight")
    page.get_by_test_id("forensic-banner").wait_for(state="visible", timeout=5000)
    page.keyboard.up("ArrowRight")

    # Verify crashScars + rleInputs saved in localStorage
    saved_stats = page.evaluate("""() => {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('turn-one-session-v1:practice:hairpin-squeeze')) {
          const val = JSON.parse(localStorage.getItem(k));
          return {
            attempts: val.attempts.length,
            scars: val.attempts.filter(a => a.crashScar).length,
            rles: val.attempts.filter(a => a.rleInputs && a.rleInputs.length > 0).length
          };
        }
      }
      return null;
    }""")
    assert saved_stats and saved_stats["attempts"] == 2 and saved_stats["scars"] == 2 and saved_stats["rles"] == 2, f"Bad saved stats: {saved_stats}"

    # Launch Attempt 3 (both prior crash scars + ghosts + challenger ghost active), capture screenshot
    page.get_by_test_id("next-attempt-btn").click()
    time.sleep(0.45)
    page.screenshot(path="/workspace/turn-one/scripts/shot-v2-ghosts.png")

    # Verify Ghosts: ON/OFF toggle works
    toggle = page.get_by_test_id("ghosts-toggle-btn")
    assert "Ghosts: ON" in toggle.inner_text()
    toggle.click()
    assert "Ghosts: OFF" in toggle.inner_text()
    toggle.click()
    assert "Ghosts: ON" in toggle.inner_text()

    # 4. Verify win modal with near-miss summary + both Copy Share Card & Copy Challenge Link buttons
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
    page.get_by_role("button", name="Monza T1", exact=True).click()
    page.get_by_test_id("summary-modal").wait_for(state="visible", timeout=3000)
    nm_text = page.get_by_test_id("nearmiss-summary").inner_text()
    assert "4 near-misses" in nm_text and "14cm shave" in nm_text and "Car #7" in nm_text, f"Bad near-miss text: {nm_text}"
    assert page.get_by_test_id("copy-share-btn").is_visible()
    assert page.get_by_test_id("copy-challenge-btn").is_visible()
    share_card = page.get_by_test_id("share-card-preview").inner_text()
    assert "⚡ 4 near-misses · 14cm shave" in share_card, f"Missing near-miss line in share card: {share_card}"
    page.screenshot(path="/workspace/turn-one/scripts/shot-v2-win.png")

    assert len(console_errors) == 0, f"Console errors: {console_errors}"
    assert len(page_errors) == 0, f"Page errors: {page_errors}"

    print(json.dumps({
        "ok": True,
        "badge_text": badge_text,
        "saved_stats": saved_stats,
        "nearmiss_summary": nm_text,
        "console_errors": len(console_errors),
        "page_errors": len(page_errors),
    }))
    browser.close()
