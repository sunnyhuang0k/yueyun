#!/usr/bin/env python3
"""Screenshots of the app for the Google Play store listing.

Starts the RELEASE binary (``npm run build`` then ``cargo build
--release`` first) with a temporary data directory holding SYNTHETIC
records (never the user's), then takes phone screenshots, 1080 x 1920
(9:16), of each screen in Chinese, English and French.

    python3 frontend/e2e/store_shots.py [--out DIR]

Default DIR: /tmp/opencode/yy/store.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import tempfile
import urllib.request
from pathlib import Path
from zoneinfo import ZoneInfo

from playwright.sync_api import Page, expect, sync_playwright

from phone import TZ, Server, open_settings, tab

# 360 x 640 CSS pixels at 3x: 1080 x 1920, what Google Play recommends.
VIEWPORT = {"width": 360, "height": 640}
SCALE = 3


def showcase(today: dt.date) -> dict:
    """A year of regular-looking cycles; the latest began 9 days ago."""
    lengths = [28, 29, 27, 30, 28, 29, 31, 28, 27, 29, 30]  # oldest first
    durations = [5, 6, 5, 5, 6, 5, 6, 5, 5, 6, 5, 5]
    start = today - dt.timedelta(days=9)
    starts = [start]
    for length in reversed(lengths):
        start -= dt.timedelta(days=length)
        starts.append(start)
    starts.reverse()
    cycles = []
    for index, (begin, days) in enumerate(zip(starts, durations)):
        end = begin + dt.timedelta(days=days - 1)
        cycles.append({
            "startDate": begin.isoformat(),
            "endDate": end.isoformat(),
            "length": days,
            "id": 1_700_000_000_000 + index,
        })
    return {"cycles": cycles, "userAge": 32, "lastSaved": "2026-01-01T00:00:00.000Z"}


def post(server: Server, path: str, body: object) -> None:
    request = urllib.request.Request(
        server.base + path, method="POST", data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json"},
    )
    urllib.request.urlopen(request, timeout=5).close()


def settle(page: Page) -> None:
    page.evaluate("window.scrollTo(0, 0)")
    page.wait_for_timeout(700)  # entrance animations


def capture(page: Page, out: Path, lang: str) -> None:
    page.evaluate(f"localStorage.setItem('yueyun.lang', '{lang}'); localStorage.setItem('yueyun.tab', 'today')")
    page.reload()
    expect(page.locator('[data-test="phase-name"]')).to_be_visible()

    settle(page)
    page.screenshot(path=str(out / f"{lang}-1-today.png"))

    page.click('[data-test="symptoms"] summary')
    page.evaluate("document.querySelector('[data-test=\"hormones\"]').scrollIntoView()")
    page.evaluate("window.scrollBy(0, -16)")
    page.wait_for_timeout(500)
    page.screenshot(path=str(out / f"{lang}-2-knowledge.png"))

    tab(page, "records")
    settle(page)
    page.screenshot(path=str(out / f"{lang}-3-records.png"))

    tab(page, "forecast")
    settle(page)
    page.screenshot(path=str(out / f"{lang}-4-forecast.png"))

    open_settings(page)
    page.click('[data-test="show-code"]')
    pairing = page.locator('[data-test="pairing"]')
    expect(pairing.locator("img, svg").first).to_be_visible()
    pairing.scroll_into_view_if_needed()
    page.evaluate("window.scrollBy(0, -16)")
    page.wait_for_timeout(500)
    page.screenshot(path=str(out / f"{lang}-5-sync.png"))
    page.request.delete(page.url.split("#")[0] + "api/pairing")  # withdraw the code
    tab(page, "today")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", type=Path, default=Path("/tmp/opencode/yy/store"))
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    today = dt.datetime.now(ZoneInfo(TZ)).date()
    with tempfile.TemporaryDirectory(prefix="yueyun-store-") as tmp:
        server = Server(Path(tmp) / "data")
        try:
            post(server, "api/import", showcase(today))
            with sync_playwright() as p:
                browser = p.chromium.launch()
                context = browser.new_context(
                    viewport=VIEWPORT, device_scale_factor=SCALE, is_mobile=True, has_touch=True,
                    timezone_id=TZ, locale="zh-CN",
                )
                page = context.new_page()
                page.goto(server.base)
                for lang in ("zh", "en", "fr"):
                    capture(page, args.out, lang)
                browser.close()
        finally:
            server.stop()
    print(f"store screenshots in {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
