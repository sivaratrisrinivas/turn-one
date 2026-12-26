import json, sys, time
from playwright.sync_api import sync_playwright

URL = "http://127.0.0.1:3094"

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path="/usr/bin/google-chrome")
    page = browser.new_page(viewport={"width": 1280, "height": 800})
    console_errors = []
    page_errors = []
    page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
    page.on("pageerror", lambda err: page_errors.append(str(err)))

    resp = page.goto(URL, wait_until="networkidle")
    assert resp and resp.status == 200, f"Bad status: {resp.status if resp else None}"
    assert "noindex" in (resp.headers.get("x-robots-tag", "")), f"Missing x-robots-tag: {resp.headers}"

    # Verify canvas exists and has dimensions
    canvas = page.get_by_test_id("game-canvas")
    box = canvas.bounding_box()
    assert box and box["width"] > 400 and box["height"] > 300, f"Bad canvas box: {box}"

    # Screenshot 1: Ready screen
    page.screenshot(path="/workspace/turn-one/scripts/shot-ready.png")

    # Launch attempt 1 and hold left arrow to trigger a barrier crash
    page.get_by_test_id("launch-btn").click()
    time.sleep(0.35)
    t_mid = page.get_by_test_id("hud-time").inner_text()
    assert float(t_mid.replace("s", "")) > 0.15, f"Timer did not advance: {t_mid}"

    page.keyboard.down("ArrowLeft")
    banner = page.get_by_test_id("forensic-banner")
    banner.wait_for(state="visible", timeout=5000)
    page.keyboard.up("ArrowLeft")
    banner_text = banner.inner_text()
    assert "at " in banner_text and "s" in banner_text, f"Unexpected banner: {banner_text}"

    # Verify chalk unlocked in localStorage
    chalk_unlocked = page.evaluate("""() => {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('turn-one-session-v1:')) {
          const val = JSON.parse(localStorage.getItem(k));
          if (val && val.unlockedChalkS > 0) return val.unlockedChalkS;
        }
      }
      return 0;
    }""")
    assert chalk_unlocked > 0, f"Chalk did not unlock: {chalk_unlocked}"

    # Click Next Attempt so chalk arrows are visible on canvas, run briefly, and take screenshot
    page.get_by_test_id("next-attempt-btn").click()
    time.sleep(0.55)
    page.screenshot(path="/workspace/turn-one/scripts/shot-chalk-run.png")

    # Switch across all 3 practice modes + Daily
    for mode_name in ["Monza T1", "Hairpin Squeeze", "Rainy Chicane", "Daily"]:
        page.get_by_role("button", name=mode_name, exact=True).click()
        time.sleep(0.15)
        assert page.get_by_test_id("game-canvas").is_visible()

    # Complete all 6 attempts on Monza T1 to verify Share Card modal
    page.get_by_role("button", name="Monza T1", exact=True).click()
    time.sleep(0.15)
    for attempt in range(6):
        if attempt == 0:
            page.get_by_test_id("launch-btn").click()
        else:
            page.get_by_test_id("next-attempt-btn").click()
        page.keyboard.down("ArrowLeft")
        if attempt < 5:
            page.get_by_test_id("forensic-banner").wait_for(state="visible", timeout=5000)
        else:
            page.get_by_test_id("summary-modal").wait_for(state="visible", timeout=5000)
        page.keyboard.up("ArrowLeft")

    share_text = page.get_by_test_id("share-card-preview").inner_text()
    assert "TURN ONE · Monza T1 (Practice)" in share_text, f"Bad share card: {share_text}"
    assert "💥" in share_text, f"Missing crash emoji in share card: {share_text}"
    page.screenshot(path="/workspace/turn-one/scripts/shot-summary.png")

    assert len(console_errors) == 0, f"Console errors: {console_errors}"
    assert len(page_errors) == 0, f"Page errors: {page_errors}"

    print(json.dumps({
        "ok": True,
        "t_mid": t_mid,
        "banner": banner_text.splitlines()[-1] if banner_text else "",
        "chalk_unlocked": round(chalk_unlocked, 1),
        "share_card_lines": len(share_text.splitlines()),
        "console_errors": len(console_errors),
        "page_errors": len(page_errors),
    }))
    browser.close()
