#!/usr/bin/env python3
"""Headless browser test runner for ContestLens (no Node.js needed).

Usage: python3 tests/run_tests.py
Starts a throwaway local HTTP server, opens tests/test.html in Chromium via Playwright,
and prints the pass/fail summary returned by the in-page assertions.
"""
import functools
import http.server
import json
import os
import socketserver
import sys
import threading

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORKSPACE = os.path.dirname(os.path.dirname(os.path.dirname(ROOT)))
os.environ.setdefault("PLAYWRIGHT_BROWSERS_PATH", os.path.join(WORKSPACE, ".pw-browsers"))
_deps = os.path.join(WORKSPACE, ".deps", "root", "usr", "lib", "x86_64-linux-gnu")
if os.path.isdir(_deps):
    os.environ["LD_LIBRARY_PATH"] = _deps + os.pathsep + os.environ.get("LD_LIBRARY_PATH", "")


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def main():
    handler = functools.partial(QuietHandler, directory=ROOT)
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()

    from playwright.sync_api import sync_playwright

    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page()
        page.goto(f"http://127.0.0.1:{port}/tests/test.html")
        page.wait_for_function("window.__TESTS_DONE__ === true", timeout=15000)
        results = page.evaluate("window.__TEST_RESULTS__")

        # smoke test the app page itself: no uncaught errors, radar renders 56 rows
        errors = []
        app = browser.new_page()
        app.on("pageerror", lambda e: errors.append(str(e)))
        app.goto(f"http://127.0.0.1:{port}/index.html")
        app.wait_for_selector("#radarBody tr", state="attached", timeout=8000)
        rows = app.locator("#radarBody tr").count()
        app.click('button[data-tab="radar"]')
        app.wait_for_selector("#radarBody tr", state="visible", timeout=4000)
        app.click('button[data-tab="analyze"]')
        app.select_option("#sampleSelect", "video-contest")
        app.click("#analyzeBtn")
        app.wait_for_selector(".verdict", timeout=8000)
        verdict = app.locator(".verdict .vlabel").inner_text()
        browser.close()

    httpd.shutdown()
    failed = [r for r in results if not r["pass"]]
    print(f"engine tests: {len(results) - len(failed)}/{len(results)} passed")
    for r in failed:
        print("  FAIL:", r["name"], "-", r["detail"])
    print(f"ui smoke: radar rows={rows}, analyzed title='{verdict}', pageerrors={len(errors)}")
    if errors:
        print("  page errors:", errors)
    ok = not failed and rows == 56 and errors == [] and verdict.strip() != ""
    print("RESULT:", "PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
