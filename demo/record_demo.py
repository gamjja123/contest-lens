#!/usr/bin/env python3
"""Record the ContestLens demo video (1280x720) from the live GitHub Pages site.

Each section's on-screen actions are paced to the matching Korean narration clip in demo/audio/.
Run: python3 demo/record_demo.py
Output: demo/raw/demo.webm (playwright video)
"""
import os
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORKSPACE = os.path.dirname(os.path.dirname(os.path.dirname(ROOT)))
os.environ.setdefault("PLAYWRIGHT_BROWSERS_PATH", os.path.join(WORKSPACE, ".pw-browsers"))
_deps = os.path.join(WORKSPACE, ".deps", "root", "usr", "lib", "x86_64-linux-gnu")
if os.path.isdir(_deps):
    os.environ["LD_LIBRARY_PATH"] = _deps + os.pathsep + os.environ.get("LD_LIBRARY_PATH", "")

AUDIO = os.path.join(ROOT, "demo", "audio")
OUT_DIR = os.path.join(ROOT, "demo", "raw")
LIVE_URL = "https://gamjja123.github.io/contest-lens/"
GAP = 0.5  # seconds of visual breathing room after each narration clip


def dur(name):
    # durations measured with ffprobe; fallback rounded values
    fixed = {"s1": 18.0, "s2": 11.0, "s3": 13.0, "s4": 10.0, "s5": 7.0, "s6": 14.0, "s7": 10.0, "s8": 16.0}
    return fixed[name]


def wheel(page, dy, steps=4, pause=180):
    for _ in range(steps):
        page.mouse.wheel(0, dy / steps)
        page.wait_for_timeout(pause)


def scroll_to_text(page, text, offset=-120):
    loc = page.locator(f"text={text}").first
    loc.scroll_into_view_if_needed()
    page.mouse.wheel(0, offset)
    page.wait_for_timeout(400)


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    # warm up the Pages CDN cache
    try:
        import requests
        requests.get(LIVE_URL, timeout=20)
        requests.get(LIVE_URL + "data/radar.json", timeout=20)
        requests.get(LIVE_URL + "app.js", timeout=20)
        requests.get(LIVE_URL + "engine/pipeline.js", timeout=20)
    except Exception as e:
        print("warmup failed (ignored):", e)

    from playwright.sync_api import sync_playwright

    with sync_playwright() as p:
        browser = p.chromium.launch()
        ctx = browser.new_context(
            viewport={"width": 1280, "height": 720},
            record_video_dir=OUT_DIR,
            record_video_size={"width": 1280, "height": 720},
            accept_downloads=True,
            locale="ko-KR",
        )
        page = ctx.new_page()

        def run_section(name, actions):
            t0 = time.time()
            actions()
            target = dur(name) + GAP
            remain = target - (time.time() - t0)
            if remain > 0.2:
                page.wait_for_timeout(int(remain * 1000))
            print(name, "done in", round(time.time() - t0, 1), "s (target", target, ")")

        # ---- s1: intro / hero
        def s1():
            page.goto(LIVE_URL, wait_until="domcontentloaded")
            page.wait_for_selector("#radarBody tr", state="attached", timeout=20000)
            page.wait_for_timeout(1200)
            wheel(page, 140, steps=2)
            page.wait_for_timeout(1200)
            wheel(page, -140, steps=2)

        # ---- s2: load sample 1, analyze, verdict
        def s2():
            page.click('button[data-tab="analyze"]')
            page.select_option("#sampleSelect", "video-contest")
            page.wait_for_timeout(900)
            page.click("#analyzeBtn")
            page.wait_for_selector(".verdict", timeout=10000)
            page.wait_for_timeout(1500)
            wheel(page, 220, steps=3)

        # ---- s3: extracted fields with evidence
        def s3():
            scroll_to_text(page, "추출 결과", offset=-100)
            page.wait_for_timeout(2200)
            wheel(page, 250, steps=4, pause=500)
            page.wait_for_timeout(1200)
            wheel(page, 260, steps=4, pause=500)
            page.wait_for_timeout(1000)

        # ---- s4: excluded sample (offline + team)
        def s4():
            wheel(page, -3000, steps=3, pause=120)
            page.wait_for_timeout(400)
            page.select_option("#sampleSelect", "student-team-offline")
            page.wait_for_timeout(900)
            page.click("#analyzeBtn")
            page.wait_for_selector(".verdict", timeout=10000)
            page.wait_for_timeout(1200)
            scroll_to_text(page, "판정 근거", offset=-90)
            page.wait_for_timeout(2500)
            wheel(page, 220, steps=3)

        # ---- s5: check-requested sample (5,000 KRW fee)
        def s5():
            wheel(page, -3000, steps=3, pause=120)
            page.wait_for_timeout(300)
            page.select_option("#sampleSelect", "small-fee")
            page.wait_for_timeout(900)
            page.click("#analyzeBtn")
            page.wait_for_selector(".verdict", timeout=10000)
            page.wait_for_timeout(900)
            scroll_to_text(page, "판정 근거", offset=-90)
            page.wait_for_timeout(1800)

        # ---- s6: classifier + duplicate guard (NEXMUSE sample)
        def s6():
            wheel(page, -3000, steps=3, pause=120)
            page.wait_for_timeout(300)
            page.select_option("#sampleSelect", "duplicate-demo")
            page.wait_for_timeout(900)
            page.click("#analyzeBtn")
            page.wait_for_selector(".verdict", timeout=10000)
            page.wait_for_timeout(700)
            scroll_to_text(page, "트랙 분류", offset=-260)
            page.wait_for_timeout(3200)
            scroll_to_text(page, "중복 응모 검사", offset=-160)
            page.wait_for_timeout(3200)

        # ---- s7: checklist + .ics + radar tab
        def s7():
            scroll_to_text(page, "할 일 체크리스트", offset=-140)
            page.wait_for_timeout(900)
            boxes = page.locator("#checklist input[type=checkbox]")
            n = boxes.count()
            for i in range(min(3, n)):
                boxes.nth(i).click()
                page.wait_for_timeout(420)
            page.wait_for_timeout(500)
            try:
                with page.expect_download(timeout=2500):
                    page.click("#btnICS")
            except Exception:
                pass
            page.wait_for_timeout(900)
            page.click('button[data-tab="radar"]')
            page.wait_for_timeout(1200)
            wheel(page, 300, steps=3, pause=350)
            page.wait_for_timeout(1200)
            # filter to hackathon track
            page.select_option("#radarTrack", "해커톤")
            page.wait_for_timeout(1500)
            page.select_option("#radarTrack", "")

        # ---- s8: about / settings / architecture
        def s8():
            page.click('button[data-tab="about"]')
            page.wait_for_timeout(1400)
            wheel(page, 260, steps=3, pause=350)
            page.wait_for_timeout(1200)
            scroll_to_text(page, "동작 구조", offset=-200)
            page.wait_for_timeout(2600)
            wheel(page, 260, steps=3, pause=400)
            page.wait_for_timeout(1500)
            wheel(page, -2000, steps=3, pause=100)

        run_section("s1", s1)
        run_section("s2", s2)
        run_section("s3", s3)
        run_section("s4", s4)
        run_section("s5", s5)
        run_section("s6", s6)
        run_section("s7", s7)
        run_section("s8", s8)

        video_path = page.video.path()
        ctx.close()
        browser.close()
        print("VIDEO:", video_path)


if __name__ == "__main__":
    main()
