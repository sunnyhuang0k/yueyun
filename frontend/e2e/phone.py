#!/usr/bin/env python3
"""End-to-end check of the embedded app on a phone-sized screen.

Starts the RELEASE binary (``cargo build --release`` first, after
``npm run build``) on a free port with a temporary data directory,
imports a SYNTHETIC desktop ``data.json`` through the interface, then
checks the two screens (Today; Calendar: its month of days, its lists of
records and predictions) against what the API computes for the same
"today", the add / end / edit / delete flows on the calendar and the
list, the language switch, export and import.  Never touches real
records: everything lives in a temp dir.

    python3 frontend/e2e/phone.py [--shots DIR] [--headed]

Screenshots of each screen (zh and en) go to DIR
(default /tmp/opencode/yy/shots).
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path
from zoneinfo import ZoneInfo

from playwright.sync_api import Page, expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
BINARY = ROOT / "target" / "release" / "yueyun-ng"
TZ = "Europe/Paris"
VIEWPORT = {"width": 390, "height": 844}

# --- Expected texts (mirror of frontend/src/i18n.ts) ------------------------

TEXT = {
    "zh": {
        "todayEmpty": "还没有周期记录",
        "recordsEmpty": "还没有记录 — 在「日历」上点经期的第一天，选「经期开始」",
        "forecastEmpty": "需要至少3条经期记录才能进行经期预测，请先添加更多记录",
        "ongoing": "进行中",
        "ongoingMeta": "等待经期结束",
        "period": "经期 {days}",
        "cycle": "周期 {days}",
        "days": lambda n: f"{n} 天",
        "dayRange": "{a} – {b}",
        "late": "月经已推迟 {n} 天，如持续推迟建议关注",
        "stage": {"early": "围绝经期早期", "late": "围绝经期晚期", "post": "可能已经绝经"},
        "lateLabel": "月经已推迟",
        "untilLabel": "距下次月经",
        "nextPeriod": "预计 {range} · 约 {days}",
        "nextPeriodWas": "原定开始 {date}",
        "hint": "经期进行中 — 结束时到「日历」点经期的最后一天，选「经期结束」。",
        "cycleDay": "周期第 {n} 天",
        "legend": ["经期", "卵泡期", "排卵", "黄体期"],
        "about": "经期约 {days}",
        "confidence": {"high": "比较准", "medium": "大致", "low": "仅供参考"},
        "range": "可能范围：{a} – {b}",
        "showMore": "显示更多预测（还有 {n} 个）",
        "showFewer": "收起",
        "chartLegend": ["预计开始", "可能范围", "每格 7 天"],
        "trend": "当前周期趋势：{t}",
        "forecastNote": "月经周期和经期天数都可能受压力、生病、年龄等影响而变化，预测仅供参考。",
        "trends": {"lengthening": "周期在逐渐延长", "shortening": "周期在逐渐缩短", "stable": "周期基本稳定"},
        "importConfirm": "导入「{name}」会用文件中的记录替换当前全部 {n} 条记录，此操作无法撤销。",
        "imported": "已导入 {n} 条记录",
        "exported": "已导出 {name}",
        "deleteConfirm": "确定要删除这条记录吗？",
        "endEmpty": "进行中 ·",
        "endBeforeStart": "结束日期不能早于开始日期",
        "duplicateStart": "已有一条开始日期为 {date} 的记录",
        "importFailed": "导入失败：{message}",
        "close": "关闭",
        "month": lambda y, m: f"{y}年{m}月",
        "weekdays": ["一", "二", "三", "四", "五", "六", "日"],
        "calLegend": ["实际经期", "预计经期", "可能范围"],
        "periodDay": "经期第 {n} 天",
        "predictedDay": "预计经期第 {n} 天",
        "possibleDay": "可能是经期",
        "recorded": "经期：{range}",
        "predicted": "预计经期：{range}",
        "possible": "可能的经期日子：{range}",
        "startHere": "经期开始",
        "endHere": "经期结束",
        "endMissing": "未填结束日期",
        "backfillHint": "再点这次经期的最后一天，选「经期结束」。",
        "endPreview": "将记为 {range}，经期 {days}",
    },
    "en": {
        "todayEmpty": "No cycle records yet",
        "recordsEmpty": "No records yet — in the Calendar, tap the first day of a period and choose “Period started”",
        "forecastEmpty": "A forecast needs at least 3 period records. Add more records first",
        "ongoing": "ongoing",
        "ongoingMeta": "Waiting for the period to end",
        "period": "Period {days}",
        "cycle": "Cycle {days}",
        "days": lambda n: "1 day" if n == 1 else f"{n} days",
        "dayRange": "{a} – {b}",
        "late": "Your period is {n} days late; keep an eye on it if the delay continues",
        "stage": {"early": "Early perimenopause", "late": "Late perimenopause", "post": "Possibly menopause"},
        "lateLabel": "Period late by",
        "untilLabel": "Next period in",
        "nextPeriod": "Expected {range} · about {days}",
        "nextPeriodWas": "Was due on {date}",
        "hint": "Period in progress — when it ends, tap its last day in the Calendar and choose “Period ended”.",
        "cycleDay": "Cycle day {n}",
        "legend": ["Period", "Follicular", "Ovulation", "Luteal"],
        "about": "Period about {days}",
        "confidence": {"high": "Fairly sure", "medium": "Approximate", "low": "Rough guess"},
        "range": "Possible range: {a} – {b}",
        "showMore": "Show {n} more predictions",
        "showFewer": "Show fewer",
        "chartLegend": ["Predicted start", "Possible range", "Each tick = 7 days"],
        "trend": "Cycle trend: {t}",
        "forecastNote": "Cycle length and period length can change with stress, illness, age and more: the forecast is for information only.",
        "trends": {
            "lengthening": "cycles are gradually getting longer",
            "shortening": "cycles are gradually getting shorter",
            "stable": "cycles are mostly stable",
        },
        "importConfirm": "Importing “{name}” replaces all {n} current records with the records in the file. This cannot be undone.",
        "imported": "{n} records imported",
        "exported": "Exported {name}",
        "deleteConfirm": "Delete this record?",
        "endEmpty": "Ongoing ·",
        "endBeforeStart": "The end date cannot be before the start date",
        "duplicateStart": "Another record already starts on {date}",
        "importFailed": "Import failed: {message}",
        "close": "Close",
        "month": lambda y, m: f"{EN_MONTHS_LONG[m - 1]} {y}",
        "weekdays": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
        "calLegend": ["Period", "Predicted period", "Possible range"],
        "periodDay": "Period day {n}",
        "predictedDay": "Estimated period day {n}",
        "possibleDay": "Possibly a period day",
        "recorded": "Period: {range}",
        "predicted": "Estimated period: {range}",
        "possible": "Possible period days: {range}",
        "startHere": "Period started",
        "endHere": "Period ended",
        "endMissing": "end not given yet",
        "backfillHint": "Now tap the last day of this period and choose “Period ended”.",
        "endPreview": "Will be saved as {range}, period {days}",
    },
}

EN_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
EN_MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July",
                  "August", "September", "October", "November", "December"]
EN_WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
ZH_WEEKDAYS = ["星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日"]


def day(text: str) -> dt.date:
    return dt.date.fromisoformat(text)


def fmt(text: str, lang: str, style: str = "full") -> str:
    """Python twin of formatDay() in frontend/src/dates.ts."""
    d = day(text)
    if lang == "zh":
        if style == "short":
            return f"{d.month}月{d.day}日"
        if style == "full":
            return f"{d.year}年{d.month}月{d.day}日"
        return f"{d.year}年{d.month}月{d.day}日{ZH_WEEKDAYS[d.weekday()]}"
    if style == "short":
        return f"{EN_MONTHS[d.month - 1]} {d.day}"
    if style == "full":
        return f"{EN_MONTHS[d.month - 1]} {d.day}, {d.year}"
    return f"{EN_WEEKDAYS[d.weekday()]}, {EN_MONTHS_LONG[d.month - 1]} {d.day}, {d.year}"


def near(text: str, lang: str, today: str, weekday: bool = False) -> str:
    """Python twin of formatDayNear(): the year only when not the year of today."""
    if text[:4] != today[:4]:
        return fmt(text, lang, "weekday" if weekday else "full")
    if not weekday:
        return fmt(text, lang, "short")
    d = day(text)
    if lang == "zh":
        return f"{d.month}月{d.day}日{ZH_WEEKDAYS[d.weekday()]}"
    return f"{EN_WEEKDAYS[d.weekday()]}, {EN_MONTHS_LONG[d.month - 1]} {d.day}"


def span(start: str, end: str, lang: str, today: str) -> str:
    """A period as the screens write it: the start near today, the end near the start."""
    return TEXT[lang]["dayRange"].format(a=near(start, lang, today), b=near(end, lang, start))


def plus(text: str, n: int) -> str:
    return (day(text) + dt.timedelta(days=n)).isoformat()


def js_round(value: float) -> int:
    """JavaScript Math.round (halves go up; Python's round goes to even)."""
    return math.floor(value + 0.5)


def norm(text: str | None) -> str:
    return " ".join((text or "").split())


def check(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def equal(actual: object, expected: object, what: str) -> None:
    check(actual == expected, f"{what}: expected {expected!r}, got {actual!r}")


# --- Server -----------------------------------------------------------------


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Server:
    def __init__(self, data_dir: Path) -> None:
        self.port = free_port()
        self.base = f"http://127.0.0.1:{self.port}/"
        self.process = subprocess.Popen(
            [str(BINARY), "--addr", f"127.0.0.1:{self.port}", "--data-dir", str(data_dir), "--no-color"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
        )
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline:
            try:
                self.get("api/records")
                return
            except (urllib.error.URLError, ConnectionError):
                if self.process.poll() is not None:
                    raise RuntimeError(f"server exited: {self.process.stderr.read().decode() if self.process.stderr else ''}")
                time.sleep(0.1)
        raise RuntimeError("server did not start")

    def get(self, path: str) -> object:
        with urllib.request.urlopen(self.base + path, timeout=5) as response:
            return json.loads(response.read())

    def refusal(self, method: str, path: str, body: object) -> str:
        """The plain-text message of a request the server must refuse."""
        request = urllib.request.Request(
            self.base + path, method=method, data=json.dumps(body).encode(),
            headers={"Content-Type": "application/json"},
        )
        try:
            urllib.request.urlopen(request, timeout=5)
        except urllib.error.HTTPError as error:
            equal(error.code, 400, f"{method} {path} status")
            return error.read().decode().strip()
        raise AssertionError(f"{method} {path} was accepted")

    def stop(self) -> None:
        self.process.terminate()
        self.process.wait(timeout=5)


# --- Synthetic records --------------------------------------------------------


def synthetic(today: dt.date) -> dict:
    """Five finished periods ending a month ago: the latest is now LATE."""
    spans = [(33, 29), (63, 58), (92, 89), (124, 117), (152, 147)]
    cycles = []
    for index, (start_ago, end_ago) in enumerate(spans):
        start = today - dt.timedelta(days=start_ago)
        end = today - dt.timedelta(days=end_ago)
        cycles.append({
            "startDate": start.isoformat(),
            "endDate": end.isoformat(),
            "length": (end - start).days + 1,
            "id": 1_700_000_000_000 + index,
        })
    return {"cycles": cycles, "userAge": 47, "lastSaved": "2026-01-01T00:00:00.000Z"}


# --- Screen checks --------------------------------------------------------------


def tab(page: Page, name: str) -> None:
    page.click(f'[data-tab="{name}"]')
    expect(page.locator(f'[data-tab="{name}"]')).to_have_attribute("aria-current", "page")
    expect(page.locator('[data-test="settings"]')).to_have_count(0)


def open_settings(page: Page) -> None:
    """Settings (menu button at the top right) in place of the tab."""
    page.click('[data-test="menu"]')
    expect(page.locator('[data-test="settings"]')).to_be_visible()
    expect(page.locator('[data-test="menu"]')).to_have_attribute("aria-pressed", "true")
    expect(page.locator('.tab[aria-current="page"]')).to_have_count(0)


def set_lang(page: Page, lang: str, back: str) -> None:
    """Switch the language in Settings, then go back to tab `back`."""
    open_settings(page)
    page.click(f'[data-lang="{lang}"]')
    expect(page.locator(f'[data-lang="{lang}"]')).to_have_attribute("aria-pressed", "true")
    tab(page, back)


def text_of(page: Page, selector: str) -> str:
    return norm(page.locator(selector).first.text_content())


def show_list(page: Page, kind: str) -> None:
    """The Calendar screen's list of `kind` (records, predictions)."""
    tab(page, "calendar")
    page.click('[data-view="list"]')
    page.click(f'[data-list="{kind}"]')
    expect(page.locator(f'[data-list="{kind}"]')).to_have_attribute("aria-pressed", "true")


def show_month(page: Page) -> None:
    """The Calendar screen's month, back on today."""
    tab(page, "calendar")
    page.click('[data-view="month"]')
    page.click('[data-test="go-today"]')
    expect(page.locator('[data-test="day"][aria-current="date"]')).to_have_attribute("aria-pressed", "true")


def month_grid(year: int, month: int) -> list[str]:
    """Python twin of monthGrid() in frontend/src/calendar.ts: six weeks, Monday first."""
    first = dt.date(year, month, 1)
    start = first - dt.timedelta(days=first.weekday())
    return [(start + dt.timedelta(days=k)).isoformat() for k in range(42)]


def day_state(d: str, records: list, predictions: list, today: str) -> str:
    """Python twin of dayInfo().state: recorded wins over predicted, predicted
    over possible; before today, only what was recorded."""
    for c in records:
        if c["end"]:
            end = c["end"]
        elif any(o["start"] > c["start"] for o in records):
            end = c["start"]  # an older period being back-filled: its first day until its end is given
        else:
            end = max(today, c["start"])  # going on: up to today only
        if c["start"] <= d <= end:
            return "period"
    if d < today:
        return "none"
    for p in predictions:
        if p["date"] <= d <= p["end-date"]:
            return "predicted"
    for p in predictions:
        if p["range-min"] <= d <= plus(p["range-max"], p["predicted-duration"] - 1):
            return "possible"
    return "none"


def select_day(page: Page, d: str) -> None:
    """Choose day `d`, turning the months with the arrows until it is shown."""
    cell = page.locator(f'[data-test="day"][data-day="{d}"]')
    for _ in range(24):
        if cell.count():
            break
        first = page.locator('[data-test="day"]').first.get_attribute("data-day") or ""
        page.click('[data-test="prev-month"]' if d < first else '[data-test="next-month"]')
    cell.click()
    expect(cell).to_have_attribute("aria-pressed", "true")


def panel_text(page: Page, test: str) -> str:
    return text_of(page, f'[data-test="day-panel"] [data-test="{test}"]')


def check_month(page: Page, server: Server, today: str, lang: str, year: int, month: int) -> None:
    """The month shown, every day as api/records and api/forecast say."""
    tx = TEXT[lang]
    records = server.get("api/records")["cycles"]
    predictions = server.get(f"api/forecast?today={today}")["predictions"] or []
    equal(text_of(page, '[data-test="month-name"]'), tx["month"](year, month), "month title")
    equal([norm(t) for t in page.locator('[data-test="weekdays"] li').all_text_contents()], tx["weekdays"], "weekdays")
    cells = page.locator('[data-test="day"]').evaluate_all(
        "cells => cells.map((c) => [c.dataset.day, c.dataset.state, c.classList.contains('outside')])")
    grid = month_grid(year, month)
    equal([c[0] for c in cells], grid, f"days of {year}-{month}")
    expected = [day_state(d, records, predictions, today) for d in grid]
    equal([c[1] for c in cells], expected, f"day states of {year}-{month}")
    equal([c[2] for c in cells], [d[:7] != f"{year}-{month:02d}" for d in grid], f"outside days of {year}-{month}")
    # The past shows only what was recorded: nothing expected behind today.
    equal([c[0] for c in cells if c[0] < today and c[1] in ("predicted", "possible")], [], "expected days before today")
    # Cells are finger targets.
    box = page.locator('[data-test="day"]').first.bounding_box()
    assert box is not None
    check(box["height"] >= 43.9, f"day cell too small: {box['height']}")


def check_calendar(page: Page, server: Server, today: str, lang: str) -> None:
    """The month of today and the next one, every day as api/records and api/forecast say."""
    tx = TEXT[lang]
    predictions = server.get(f"api/forecast?today={today}")["predictions"] or []
    show_month(page)
    year, month = int(today[:4]), int(today[5:7])
    for step in range(2):
        if step:
            page.click('[data-test="next-month"]')
            year, month = (year + 1, 1) if month == 12 else (year, month + 1)
        check_month(page, server, today, lang, year, month)
    equal([norm(t) for t in page.locator('[data-test="calendar-legend"] li').all_text_contents()], tx["calLegend"], "calendar legend")
    note = page.locator('[data-test="calendar-note"]')
    if predictions:
        equal(norm(note.text_content()), tx["forecastNote"], "calendar note")
    else:
        expect(note).to_have_count(0)
    page.click('[data-test="go-today"]')
    equal(text_of(page, '[data-test="day-heading"]'), near(today, lang, today, weekday=True), "chosen day: today")
    equal(page.locator('[data-test="day"][aria-current="date"]').get_attribute("data-day"), today, "today's mark")


def check_today(page: Page, server: Server, today: str, lang: str) -> dict:
    tx = TEXT[lang]
    info = server.get(f"api/today?today={today}")
    phases = server.get("api/phases")
    tab(page, "today")
    phase = info["phase"]
    if phase is None:
        expect(page.locator('[data-test="today-empty"]')).to_contain_text(tx["todayEmpty"])
        return info
    expect(page.locator('[data-test="phase-name"]')).to_be_visible()
    k = phases[phase["phase"]]
    equal(text_of(page, '[data-test="today-date"]'), near(today, lang, today, weekday=True), "today date")
    equal(text_of(page, '[data-test="phase-name"]'), k["name"][lang], "phase name")
    # The stage of the transition, as the API judges it.
    # The stage of the transition: a card only once the records show a change.
    if info["stage"]["stage"] in tx["stage"]:
        equal(text_of(page, '[data-test="stage"] summary'), tx["stage"][info["stage"]["stage"]], "stage")
    else:
        expect(page.locator('[data-test="stage"]')).to_have_count(0)
    # The doctor card: there exactly when the API finds signs, one line each.
    equal(page.locator('[data-test="signs"] .sign').count(), len(info["signs"]), "doctor signs")
    equal(text_of(page, '[data-test="phase-description"]'), k["description"][lang], "phase description")
    equal(text_of(page, '[data-test="cycle-day"]'), str(phase["cycle-day"]), "cycle day")
    equal(text_of(page, ".phase-day"), tx["cycleDay"].format(n=phase["cycle-day"]), "cycle day line")
    # The big number: days until the next period, or days late (never negative).
    late = phase["is-late"]
    count = abs(phase["days-until-next"]) if late else phase["days-until-next"]
    equal(text_of(page, '[data-test="days-until-next"]'), str(count), "days until next")
    equal(text_of(page, ".hero-count"), tx["days"](count), "countdown with its unit")
    equal(text_of(page, '[data-test="countdown-label"]'), tx["lateLabel"] if late else tx["untilLabel"], "late/until label")
    equal("late" in (page.locator('[data-test="hero"]').get_attribute("class") or "").split(), late, "late look")
    # The days expected: Today's own next date (not the forecast's), as
    # long as the forecast's first period, else the average period.
    start = phase["next-period-date"]
    if late:
        expected_day = near(start, lang, today)
        equal(text_of(page, '[data-test="next-period"]'), expected_day, "next period")
        equal(text_of(page, ".hero-next"), tx["nextPeriodWas"].format(date=expected_day), "next line")
    else:
        predictions = server.get(f"api/forecast?today={today}")["predictions"]
        days = predictions[0]["predicted-duration"] if predictions else js_round(info["stats"]["avg-period-length"])
        expected_range = span(start, plus(start, days - 1), lang, today)
        equal(text_of(page, '[data-test="next-period"]'), expected_range, "next period")
        equal(text_of(page, ".hero-next"), tx["nextPeriod"].format(range=expected_range, days=tx["days"](days)), "next line")
    # The number is the largest text of the screen.
    sizes = page.evaluate("""() => [...document.querySelectorAll('.today *')]
        .filter((el) => el.childElementCount === 0 && el.textContent.trim())
        .map((el) => [el.dataset.test || el.className, parseFloat(getComputedStyle(el).fontSize)])""")
    biggest = max(sizes, key=lambda item: item[1])
    equal(biggest[0], "days-until-next", "largest text")
    hint = page.locator('[data-test="ongoing-hint"]')
    if phase["show-ongoing-hint"]:
        equal(norm(hint.text_content()), tx["hint"], "ongoing hint")
    else:
        expect(hint).to_have_count(0)
    notice = page.locator('[data-test="late-notice"]')
    if late:
        equal(norm(notice.text_content()), tx["late"].format(n=abs(phase["days-until-next"])), "late notice")
    else:
        expect(notice).to_have_count(0)
    # The bar, in the main card: each phase takes its share of the average
    # cycle, the marker sits on today, the legend names the four phases.
    expect(page.locator('[data-test="hero"] [data-test="progress"]')).to_have_count(1)
    equal([norm(t) for t in page.locator('[data-test="legend"] li').all_text_contents()], tx["legend"], "legend")
    equal(page.locator('[data-test="legend"] li.current').get_attribute("data-legend"), phase["phase"], "legend current")
    avg = phase["avg-cycle-length"]
    bar = page.locator(".bar").bounding_box()
    assert bar is not None
    bounds = {
        "menstruation": (0, phase["menstruation-end"]),
        "follicular": (phase["menstruation-end"], phase["follicular-end"]),
        "ovulation": (phase["follicular-end"], phase["ovulation-end"]),
        "luteal": (phase["ovulation-end"], avg),
    }
    for pid, (a, b) in bounds.items():
        box = page.locator(f'[data-segment="{pid}"]').bounding_box()
        assert box is not None
        expected = max(0.0, (b - a) / avg) * bar["width"]
        check(abs(box["width"] - expected) < 1.5, f"segment {pid}: width {box['width']} != {expected}")
    current = page.locator('[aria-current="step"]')
    equal(current.get_attribute("data-segment"), phase["phase"], "current segment")
    tip = page.locator(".marker-tip").bounding_box()
    assert tip is not None
    at = bar["x"] + min((phase["cycle-day"] - 0.5) / avg, 1) * bar["width"]
    check(abs(tip["x"] + tip["width"] / 2 - at) < 1.5, "marker position")
    # Knowledge of the current phase: folded on arrival, opened by its head.
    for fold in ("hormones", "symptoms", "precautions", "relief"):
        card = page.locator(f'[data-test="{fold}"]')
        expect(card).not_to_have_attribute("open", "")
        expect(card.locator("summary + *")).to_be_hidden()
        card.locator("summary").click()
        expect(card.locator("summary + *")).to_be_visible()
    equal(text_of(page, '[data-test="hormones"] .body-text'), k["hormone-info"][lang], "hormones")
    equal([norm(t) for t in page.locator('[data-test="symptoms"] li').all_text_contents()], k["symptoms"][lang], "symptoms")
    equal(
        [norm(t) for t in page.locator('[data-test="precautions"] li span:last-child').all_text_contents()],
        k["precautions"][lang], "precautions",
    )
    equal([norm(t) for t in page.locator('[data-test="relief"] li').all_text_contents()], k["relief"][lang], "relief")
    return info


def check_records(page: Page, server: Server, today: str, lang: str) -> list:
    tx = TEXT[lang]
    records = server.get("api/records")["cycles"]
    stats = server.get(f"api/today?today={today}")["stats"]
    show_list(page, "records")
    rows = page.locator('[data-test="record"]')
    if not records:
        expect(page.locator('[data-test="records-empty"]')).to_contain_text(tx["recordsEmpty"])
        return records
    expect(rows).to_have_count(len(records))
    # One group per year a period started in, newest first, rows in order.
    years = list(dict.fromkeys(c["start"][:4] for c in records))
    equal([norm(t) for t in page.locator('[data-test="year-head"]').all_text_contents()], years, "year groups")
    for year in years:
        ids = page.locator(f'[data-test="year"][data-year="{year}"] [data-test="record"]').evaluate_all(
            "rows => rows.map((r) => r.dataset.id)")
        equal(ids, [str(c["id"]) for c in records if c["start"][:4] == year], f"rows of {year}")
    expect(page.locator('[data-test="length-class"]')).to_have_count(0)
    for i, c in enumerate(records):
        row = rows.nth(i)
        equal(row.get_attribute("data-id"), str(c["id"]), f"row {i} id")
        ongoing = c["end"] is None or not c["length"]
        if ongoing:
            end = tx["ongoing"]
        else:
            end = fmt(c["end"], lang, "short" if c["end"][:4] == c["start"][:4] else "full")
        equal(norm(row.locator('[data-test="record-range"]').text_content()),
              tx["dayRange"].format(a=fmt(c["start"], lang, "short"), b=end), f"row {i} range")
        expect(row.locator('[data-test="more"]')).to_have_attribute("aria-expanded", "false")
        meta = norm(row.locator('[data-test="record-meta"]').text_content())
        if ongoing:
            equal(meta, tx["ongoingMeta"], f"row {i} meta")
            expect(row.locator('[data-test="add-end"]')).to_be_visible()
            continue
        expected = tx["period"].format(days=tx["days"](c["length"]))
        if i < len(records) - 1 and stats and i < len(stats["cycle-lengths"]):
            expected += " · " + tx["cycle"].format(days=tx["days"](stats["cycle-lengths"][i]))
        equal(meta, expected, f"row {i} meta")
    return records


def record_action(page: Page, record_id: int, action: str) -> None:
    """Edit or delete a record through its "more" menu."""
    row = page.locator(f'[data-test="record"][data-id="{record_id}"]')
    row.locator('[data-test="more"]').click()
    expect(row.locator('[data-test="more"]')).to_have_attribute("aria-expanded", "true")
    expect(row.locator('[role="menu"]')).to_be_visible()
    row.locator(f'[data-test="record-menu"] [data-test="{action}"]').click()
    expect(page.locator('[data-test="record-menu"]')).to_have_count(0)


def check_forecast(page: Page, server: Server, today: str, lang: str) -> dict:
    tx = TEXT[lang]
    forecast = server.get(f"api/forecast?today={today}")
    show_list(page, "predictions")
    # The trend: one line above the list (with statistics), no notes card.
    expect(page.locator('[data-test="notes"]')).to_have_count(0)
    trend = page.locator('[data-test="trend"]')
    if forecast["stats"] is None:
        expect(trend).to_have_count(0)
    else:
        expect(trend).to_have_count(1)
        equal(text_of(page, '[data-test="trend"]'), tx["trend"].format(t=tx["trends"][forecast["stats"]["trend"]]), "trend")
    predictions = forecast["predictions"]
    if predictions is None:
        expect(page.locator('[data-test="forecast-empty"]')).to_contain_text(tx["forecastEmpty"])
        expect(page.locator('[data-test="forecast-note"]')).to_have_count(0)
        return forecast
    equal(text_of(page, '[data-test="forecast-note"]'), tx["forecastNote"], "forecast note")
    items = page.locator('[data-test="prediction"]')
    # How to read the charts: once, above the list.
    equal([norm(t) for t in page.locator('[data-test="chart-legend"] li').all_text_contents()], tx["chartLegend"], "chart legend")
    # The next three; the rest behind the button.
    more = page.locator('[data-test="more-predictions"]')
    if len(predictions) > 3:
        expect(items).to_have_count(3)
        expect(more).to_have_attribute("aria-expanded", "false")
        equal(norm(more.text_content()), tx["showMore"].format(n=len(predictions) - 3), "show more")
        more.click()
        expect(more).to_have_attribute("aria-expanded", "true")
        equal(norm(more.text_content()), tx["showFewer"], "show fewer")
    else:
        expect(more).to_have_count(0)
    expect(items).to_have_count(len(predictions))
    # One time scale for every chart: the predicted day in the middle, the
    # band as many days wide as the range, the axis as wide as the widest
    # range plus three days on each side.
    half = max(max((day(p["date"]) - day(p["range-min"])).days, (day(p["range-max"]) - day(p["date"])).days)
               for p in predictions) + 3
    for i, p in enumerate(predictions):
        chart = items.nth(i).locator('[data-test="prediction-chart"]').bounding_box()
        band = items.nth(i).locator('[data-test="prediction-band"]').bounding_box()
        dot = items.nth(i).locator('[data-test="prediction-dot"]').bounding_box()
        assert chart and band and dot
        per_day = chart["width"] / (2 * half + 1)
        days = (day(p["range-max"]) - day(p["range-min"])).days + 1
        check(abs(band["width"] - days * per_day) < 1.5, f"#{i} band: {band['width']} != {days * per_day}")
        start = chart["x"] + (half + 0.5 + (day(p["range-min"]) - day(p["date"])).days - 0.5) * per_day
        check(abs(band["x"] - start) < 1.5, f"#{i} band start")
        check(abs(dot["x"] + dot["width"] / 2 - (chart["x"] + chart["width"] / 2)) < 1.5, f"#{i} dot in the middle")
    for i, p in enumerate(predictions):
        item = items.nth(i)
        get = lambda name: norm(item.locator(f'[data-test="{name}"]').text_content())  # noqa: E731
        equal(norm(item.locator(".item-number").text_content()), str(p["cycle-number"]), f"#{i} number")
        equal(get("prediction-date"), span(p["date"], p["end-date"], lang, today), f"#{i} days")
        equal(get("prediction-period"), tx["about"].format(days=tx["days"](p["predicted-duration"])), f"#{i} period")
        equal(get("prediction-confidence"), tx["confidence"][p["confidence"]], f"#{i} confidence")
        equal(get("prediction-cycle"), tx["cycle"].format(days=tx["days"](p["predicted-cycle-length"])), f"#{i} cycle")
        equal(get("prediction-range"),
              tx["range"].format(a=near(p["range-min"], lang, p["date"]), b=near(p["range-max"], lang, p["date"])),
              f"#{i} range")
    return forecast


def shot(page: Page, path: Path) -> None:
    """Whole page as the phone shows it: the viewport is stretched to the
    page height so the fixed tab bar lands at the bottom, not mid-page."""
    page.evaluate("document.documentElement.scrollTop = 0")
    page.wait_for_timeout(500)  # let the entrance animations end
    height = page.evaluate("document.documentElement.scrollHeight")
    page.set_viewport_size({"width": VIEWPORT["width"], "height": max(height, VIEWPORT["height"])})
    page.wait_for_timeout(100)
    page.screenshot(path=str(path))
    page.set_viewport_size(VIEWPORT)


TYPE = """el => { const s = getComputedStyle(el); return [s.fontFamily, s.fontSize, s.fontWeight, s.color]; }"""


def check_all(page: Page, server: Server, today: str, lang: str, shots: Path | None = None) -> None:
    titles, dates = {}, {}
    for name, run in (("today", check_today), ("calendar", check_calendar), ("records", check_records),
                      ("forecast", check_forecast)):
        run(page, server, today, lang)
        titles[name] = page.locator(".screen-head .screen-title").first.evaluate(TYPE)
        strong = page.locator(".date-strong")
        if strong.count():
            dates[name] = strong.first.evaluate(TYPE)
        if shots:
            shot(page, shots / f"{name}-{lang}.png")
    # One heading style and one emphasised-date style on every screen.
    equal(len({tuple(v) for v in titles.values()}), 1, f"screen titles alike: {titles}")
    check(len({tuple(v) for v in dates.values()}) <= 1, f"emphasised dates alike: {dates}")
    if server.get("api/records")["cycles"]:
        seen = ["records", "today"]
        if server.get(f"api/forecast?today={today}")["predictions"] is not None:
            seen.append("forecast")
        equal(sorted(dates), sorted(seen), "screens with an emphasised date")


# --- Scenario -------------------------------------------------------------------


def run(shots: Path, headed: bool) -> None:
    shots.mkdir(parents=True, exist_ok=True)
    today_date = dt.datetime.now(ZoneInfo(TZ)).date()
    today = today_date.isoformat()
    with tempfile.TemporaryDirectory(prefix="yueyun-e2e-") as tmp:
        tmp_path = Path(tmp)
        data_file = tmp_path / "data.json"
        desktop = synthetic(today_date)
        data_file.write_text(json.dumps(desktop, ensure_ascii=False), encoding="utf-8")
        bad_file = tmp_path / "broken.json"
        bad_file.write_text(json.dumps({"cycles": [], "userAge": 47, "secret": True}), encoding="utf-8")
        server = Server(tmp_path / "data")
        try:
            with sync_playwright() as p:
                browser = p.chromium.launch(headless=not headed)
                context = browser.new_context(
                    viewport=VIEWPORT, device_scale_factor=2, is_mobile=True, has_touch=True,
                    timezone_id=TZ, locale="zh-CN", accept_downloads=True,
                )
                page = context.new_page()
                errors: list[str] = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                # Every write to api/cycles the page sends (POST add, PUT edit).
                writes: list[str] = []
                page.on("request", lambda r: writes.append(f"{r.method} {r.url}")
                        if "/api/cycles" in r.url and r.method in ("POST", "PUT") else None)

                def refused_locally(message: str, what: str) -> None:
                    """Save is refused in the page with `message`; nothing reaches the server."""
                    sent = len(writes)
                    page.click('[data-test="save"]')
                    expect(page.locator('[data-test="form-error"]')).to_have_text(message)
                    page.wait_for_timeout(300)  # a request, if any, would have left by now
                    equal(writes[sent:], [], f"{what}: requests to api/cycles")
                page.goto(server.base)

                # 1. Empty app, default language zh, default tab Today.
                expect(page.locator('[data-tab="today"]')).to_have_attribute("aria-current", "page")
                expect(page.locator('.top [data-lang]')).to_have_count(0)  # the switch lives in Settings
                open_settings(page)
                expect(page.locator('[data-lang="zh"]')).to_have_attribute("aria-pressed", "true")
                page.click('[data-test="menu"]')  # closes Settings: back to the same tab
                expect(page.locator('[data-test="settings"]')).to_have_count(0)
                expect(page.locator('[data-tab="today"]')).to_have_attribute("aria-current", "page")
                check_all(page, server, today, "zh")
                shot(page, shots / "empty-records-zh.png")
                # Today's empty state opens the month on today, where a period is recorded.
                tab(page, "today")
                page.click('[data-test="today-add"]')
                expect(page.locator('[data-tab="calendar"]')).to_have_attribute("aria-current", "page")
                expect(page.locator(f'[data-test="day"][data-day="{today}"]')).to_have_attribute("aria-pressed", "true")
                equal(text_of(page, '[data-test="start-here"]'), TEXT["zh"]["startHere"], "start on an empty calendar")
                expect(page.locator('[data-test="cycle-form"]')).to_have_count(0)

                # 2. Import the synthetic desktop file through the interface (in Settings).
                show_list(page, "records")
                expect(page.locator('[data-test="data"]')).to_have_count(0)  # not on the records list
                open_settings(page)
                expect(page.locator('[data-test="data"]')).to_be_visible()
                page.set_input_files('[data-test="import-file"]', str(bad_file))
                expect(page.locator('[role="alertdialog"]')).to_be_visible()
                page.click(".confirm-ok")
                refusal = server.refusal("POST", "api/import", {"cycles": [], "userAge": 47, "secret": True})
                expect(page.locator('[role="alertdialog"] [role="alert"]')).to_have_text(
                    TEXT["zh"]["importFailed"].format(message=refusal))
                page.click('[role="alertdialog"] button:has-text("取消")')
                page.set_input_files('[data-test="import-file"]', str(data_file))
                expect(page.locator('[role="alertdialog"] .confirm-message')).to_have_text(
                    TEXT["zh"]["importConfirm"].format(name="data.json", n=0))
                page.click(".confirm-ok")
                expect(page.locator('[data-test="data-note"]')).to_have_text(
                    TEXT["zh"]["imported"].format(n=len(desktop["cycles"])))
                equal(len(server.get("api/records")["cycles"]), 5, "records after import")

                # 3. The two screens, zh, against the API: the latest period is late.
                check_all(page, server, today, "zh", shots)
                check(server.get(f"api/today?today={today}")["phase"]["is-late"], "synthetic data should be late")
                first = server.get(f"api/forecast?today={today}")["predictions"][0]
                print(f"Today's next period {server.get(f'api/today?today={today}')['phase']['next-period-date']},"
                      f" the forecast's first {first['date']}")

                # 4. Language switch, persisted across a reload with the last tab
                #    and the last list (Settings being open is not remembered).
                set_lang(page, "en", "today")
                expect(page).to_have_title("Yueyun")
                check_all(page, server, today, "en", shots)
                open_settings(page)
                page.reload()
                expect(page.locator('[data-test="settings"]')).to_have_count(0)
                expect(page.locator('[data-tab="calendar"]')).to_have_attribute("aria-current", "page")
                expect(page.locator('[data-view="list"]')).to_have_attribute("aria-pressed", "true")
                expect(page.locator('[data-list="predictions"]')).to_have_attribute("aria-pressed", "true")
                expect(page).to_have_title("Yueyun")
                equal(page.evaluate("document.documentElement.lang"), "en", "html lang")
                open_settings(page)
                expect(page.locator('[data-lang="en"]')).to_have_attribute("aria-pressed", "true")
                shot(page, shots / "settings-en.png")
                # French: the screens come from the French tables and data.
                page.click('[data-lang="fr"]')
                expect(page.locator('[data-lang="fr"]')).to_have_attribute("aria-pressed", "true")
                equal(page.evaluate("document.documentElement.lang"), "fr", "html lang")
                tab(page, "today")
                equal(text_of(page, '[data-tab="today"]'), "Aujourd’hui", "fr tab")
                equal(text_of(page, '[data-tab="calendar"]'), "Calendrier", "fr tab")
                fr_phase = server.get(f"api/today?today={today}")["phase"]["phase"]
                equal(text_of(page, '[data-test="phase-name"]'), server.get("api/phases")[fr_phase]["name"]["fr"], "fr phase name")
                shot(page, shots / "today-fr.png")
                show_list(page, "predictions")
                expect(page.locator('[data-test="forecast-note"]')).to_contain_text("à titre indicatif")
                shot(page, shots / "forecast-fr.png")
                show_month(page)
                equal(text_of(page, '[data-test="month-name"]'),
                      f"{['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'][today_date.month - 1]} {today_date.year}",
                      "fr month")
                shot(page, shots / "calendar-fr.png")
                open_settings(page)
                shot(page, shots / "settings-fr.png")
                page.click('[data-lang="zh"]')
                expect(page.locator('[data-lang="zh"]')).to_have_attribute("aria-pressed", "true")
                expect(page).to_have_title("月韵")

                # 5. Back-fill an old period on the calendar: its first day,
                #    经期开始, then its last day, 经期结束 (only the two actions:
                #    no add button on the month nor on the list).
                show_list(page, "records")
                expect(page.locator('[data-test="add"]')).to_have_count(0)
                show_month(page)
                expect(page.locator('[data-test="calendar-add"]')).to_have_count(0)
                old_start, old_end = plus(today, -50), plus(today, -46)
                next_start = server.get("api/records")["cycles"][0]["start"]  # 33 days ago
                select_day(page, old_start)
                sent = len(writes)
                page.click('[data-test="start-here"]')
                expect(page.locator('[data-test="backfill-hint"]')).to_have_text(TEXT["zh"]["backfillHint"])
                equal(writes[sent:], [f"POST {server.base}api/cycles"], "back-fill start: requests to api/cycles")
                records = server.get("api/records")["cycles"]
                old = next(c for c in records if c["start"] == old_start)
                equal((len(records), old["end"]), (6, None), "back-filled start")
                expect(page.locator(f'[data-test="day"][data-day="{old_start}"]')).to_have_attribute("aria-pressed", "true")
                equal(panel_text(page, "day-range"),
                      TEXT["zh"]["recorded"].format(range=TEXT["zh"]["dayRange"].format(a=near(old_start, "zh", today), b=TEXT["zh"]["endMissing"])),
                      "back-fill range")
                check_month(page, server, today, "zh", int(old_start[:4]), int(old_start[5:7]))
                check_today(page, server, today, "zh")  # Today keeps the latest period's view
                expect(page.locator('[data-test="ongoing-hint"]')).to_have_count(0)
                show_month(page)
                # Its end: before the next record's start; nothing else meanwhile.
                select_day(page, next_start)
                expect(page.locator('[data-test="start-here"], [data-test="end-here"]')).to_have_count(0)
                select_day(page, today)
                expect(page.locator('[data-test="start-here"], [data-test="end-here"]')).to_have_count(0)
                select_day(page, old_end)
                equal(panel_text(page, "end-preview"),
                      TEXT["zh"]["endPreview"].format(range=span(old_start, old_end, "zh", today), days=TEXT["zh"]["days"](5)),
                      "back-fill end preview")
                shot(page, shots / "calendar-backfill-zh.png")
                sent = len(writes)
                page.click('[data-test="end-here"]')
                expect(page.locator('[data-test="end-here"]')).to_have_count(0)
                equal(writes[sent:], [f"PUT {server.base}api/cycles/{old['id']}"], "back-fill end: requests to api/cycles")
                old = next(c for c in server.get("api/records")["cycles"] if c["id"] == old["id"])
                equal((old["start"], old["end"], old["length"]), (old_start, old_end, 5), "back-filled period")
                check_month(page, server, today, "zh", int(old_start[:4]), int(old_start[5:7]))
                check_records(page, server, today, "zh")
                # Deleted again from the list's menu (cancel first, then confirm).
                record_action(page, old["id"], "delete")
                expect(page.locator('[role="alertdialog"] .confirm-message')).to_have_text(TEXT["zh"]["deleteConfirm"])
                page.click('[role="alertdialog"] button:has-text("取消")')
                expect(page.locator('[role="alertdialog"]')).to_have_count(0)
                equal(len(server.get("api/records")["cycles"]), 6, "records after cancel")
                record_action(page, old["id"], "delete")
                page.click(".confirm-ok")
                expect(page.locator(f'[data-test="record"][data-id="{old["id"]}"]')).to_have_count(0)
                equal(len(check_records(page, server, today, "zh")), 5, "records after deleting the back-filled period")

                # 6. On the calendar: nothing to record in the future; a period
                #    started two days ago with one tap, going on up to today.
                show_month(page)
                tomorrow = plus(today, 1)
                select_day(page, tomorrow)
                expect(page.locator('[data-test="start-here"], [data-test="end-here"]')).to_have_count(0)
                page.click('[data-test="go-today"]')
                start = plus(today, -2)
                select_day(page, start)
                equal(text_of(page, '[data-test="start-here"]'), TEXT["zh"]["startHere"], "start button")
                sent = len(writes)
                page.click('[data-test="start-here"]')
                expect(page.locator(f'[data-test="day"][data-day="{start}"]')).to_have_attribute("data-state", "period")
                equal(writes[sent:], [f"POST {server.base}api/cycles"], "start: requests to api/cycles")
                records = server.get("api/records")["cycles"]
                equal(len(records), 6, "records after start")
                added = records[0]
                equal((added["start"], added["end"]), (start, None), "started record")
                equal(panel_text(page, "day-status"), TEXT["zh"]["periodDay"].format(n=1), "started day")
                check_calendar(page, server, today, "zh")
                expect(page.locator(f'[data-test="day"][data-day="{tomorrow}"]')).not_to_have_attribute("data-state", "period")
                check_records(page, server, today, "zh")
                check_today(page, server, today, "zh")
                expect(page.locator('[data-test="ongoing-hint"]')).to_be_visible()
                shot(page, shots / "today-ongoing-zh.png")

                # 7. End it today from the calendar, with the preview of what is saved.
                show_month(page)
                equal(panel_text(page, "end-preview"),
                      TEXT["zh"]["endPreview"].format(range=span(start, today, "zh", today), days=TEXT["zh"]["days"](3)),
                      "end preview")
                shot(page, shots / "calendar-end-zh.png")
                sent = len(writes)
                page.click('[data-test="end-here"]')
                expect(page.locator('[data-test="end-here"]')).to_have_count(0)
                equal(writes[sent:], [f"PUT {server.base}api/cycles/{added['id']}"], "end: requests to api/cycles")
                records = server.get("api/records")["cycles"]
                equal((records[0]["end"], records[0]["length"]), (today, 3), "ended record")
                equal(panel_text(page, "day-range"), TEXT["zh"]["recorded"].format(range=span(start, today, "zh", today)), "ended range")
                check_calendar(page, server, today, "zh")

                # 8. Edit from the calendar: an end before the start, a start
                #    another record has, are refused in the page, in the
                #    reader's language and without a request; then a valid end.
                before = plus(today, -5)
                select_day(page, start)
                page.click('[data-test="day-edit"]')
                taken = server.get("api/records")["cycles"][1]["start"]
                page.fill('[data-test="start"]', taken)
                refused_locally(TEXT["zh"]["duplicateStart"].format(date=fmt(taken, "zh")), "duplicate start")
                page.click('[data-test="clear-end"]')
                expect(page.locator('[data-test="end-hint"]')).to_contain_text(TEXT["zh"]["endEmpty"])
                page.click(f'.sheet [aria-label="{TEXT["zh"]["close"]}"]')
                expect(page.locator('[data-test="cycle-form"]')).to_have_count(0)
                for lang in ("en", "zh"):
                    set_lang(page, lang, "calendar")
                    select_day(page, start)
                    page.click('[data-test="day-edit"]')
                    expect(page.locator('[data-test="start"]')).to_have_value(start)
                    page.fill('[data-test="end"]', before)
                    refused_locally(TEXT[lang]["endBeforeStart"], f"end before start ({lang})")
                    page.screenshot(path=str(shots / f"edit-error-{lang}.png"))
                    if lang == "en":
                        page.click(f'.sheet [aria-label="{TEXT[lang]["close"]}"]')
                        expect(page.locator('[data-test="cycle-form"]')).to_have_count(0)
                yesterday = plus(today, -1)
                page.fill('[data-test="end"]', yesterday)
                expect(page.locator('[data-test="form-error"]')).to_have_count(0)
                sent = len(writes)
                page.click('[data-test="save"]')
                expect(page.locator('[data-test="cycle-form"]')).to_have_count(0)
                equal(writes[sent:], [f"PUT {server.base}api/cycles/{added['id']}"], "edit: requests to api/cycles")
                records = check_records(page, server, today, "zh")
                equal((records[0]["end"], records[0]["length"]), (yesterday, 2), "edited record")
                check_calendar(page, server, today, "zh")
                check_today(page, server, today, "zh")
                check_forecast(page, server, today, "zh")

                # 9. The list's "more" menu closes on Escape (focus back on its
                #    button) and on a tap outside; then delete from the calendar
                #    through the in-app dialog (cancel first, then confirm).
                show_list(page, "records")
                row = page.locator(f'[data-test="record"][data-id="{added["id"]}"]')
                menu = page.locator('[data-test="record-menu"]')
                row.locator('[data-test="more"]').click()
                expect(menu).to_have_count(1)
                expect(row.locator('[role="menuitem"]').first).to_be_focused()
                page.keyboard.press("Escape")
                expect(menu).to_have_count(0)
                expect(row.locator('[data-test="more"]')).to_be_focused()
                row.locator('[data-test="more"]').click()
                expect(menu).to_have_count(1)
                for item in menu.locator('[role="menuitem"]').all():
                    box = item.bounding_box()
                    assert box is not None
                    check(box["height"] >= 43.9, f"menu item too small: {box['height']}")
                page.mouse.click(5, 300)
                expect(menu).to_have_count(0)
                show_month(page)
                select_day(page, start)
                page.click('[data-test="day-delete"]')
                expect(page.locator('[role="alertdialog"] .confirm-message')).to_have_text(TEXT["zh"]["deleteConfirm"])
                page.click('[role="alertdialog"] button:has-text("取消")')
                expect(page.locator('[role="alertdialog"]')).to_have_count(0)
                equal(len(server.get("api/records")["cycles"]), 6, "records after cancel")
                page.click('[data-test="day-delete"]')
                page.click(".confirm-ok")
                expect(page.locator(f'[data-test="day"][data-day="{start}"]')).not_to_have_attribute("data-state", "period")
                equal(len(server.get("api/records")["cycles"]), 5, "records after delete")
                check_calendar(page, server, today, "zh")
                equal(len(check_records(page, server, today, "zh")), 5, "records after delete")
                check_today(page, server, today, "zh")

                # 10. Export (in Settings): a download named by the server, holding the records.
                open_settings(page)
                with page.expect_download() as download_info:
                    page.click('[data-test="export"]')
                download = download_info.value
                equal(download.suggested_filename, f"yueyun-{today}.json", "export file name")
                exported = json.loads(Path(download.path()).read_text(encoding="utf-8"))
                equal(exported["cycles"], desktop["cycles"], "exported cycles")
                equal(exported["userAge"], desktop["userAge"], "exported age")
                expect(page.locator('[data-test="data-note"]')).to_have_text(
                    TEXT["zh"]["exported"].format(name=f"yueyun-{today}.json"))

                # 11. Import the export again: replaces 5 records with 5.
                again = tmp_path / download.suggested_filename
                download.save_as(str(again))
                page.set_input_files('[data-test="import-file"]', str(again))
                expect(page.locator('[role="alertdialog"] .confirm-message')).to_have_text(
                    TEXT["zh"]["importConfirm"].format(name=again.name, n=5))
                page.click(".confirm-ok")
                expect(page.locator('[data-test="data-note"]')).to_have_text(TEXT["zh"]["imported"].format(n=5))
                check_all(page, server, today, "zh")

                # 12. Phone layout: tab bar at the bottom, big enough targets, no sideways scroll.
                box = page.locator(".tabs").bounding_box()
                assert box is not None
                check(abs(box["y"] + box["height"] - VIEWPORT["height"]) < 1, "tab bar at the bottom")
                def check_targets() -> None:
                    # The finger target: the box, grown by an invisible ::after
                    # margin where compact buttons have one.
                    for target in page.locator('.tab, [data-test="menu"], .langs button, .btn, .choice, .seg-btn, '
                                               '[data-test="day"], [data-test="month-title"], [data-month]').all():
                        if not target.is_visible():
                            continue
                        height = target.evaluate("""el => {
                            const box = el.getBoundingClientRect().height;
                            const after = getComputedStyle(el, '::after');
                            if (after.content === 'none' || after.position !== 'absolute') return box;
                            return Math.max(box, box - parseFloat(after.top) - parseFloat(after.bottom));
                        }""")
                        check(height >= 43.9, f"touch target too small: {norm(target.text_content())!r} {height}")
                    equal(page.evaluate("document.documentElement.scrollWidth"), VIEWPORT["width"], "page width")

                check_targets()  # the predictions list
                show_list(page, "records")
                check_targets()
                show_month(page)
                check_targets()
                page.click('[data-test="month-title"]')
                expect(page.locator('[data-test="month-picker"]')).to_be_visible()
                check_targets()
                page.locator('[data-test="month-picker"] [data-month="1"]').click()
                expect(page.locator('[data-test="month-picker"]')).to_have_count(0)
                equal(text_of(page, '[data-test="month-name"]'), TEXT["zh"]["month"](today_date.year, 1), "picked month")
                page.click('[data-test="go-today"]')
                open_settings(page)
                expect(page.locator('[data-test="show-code"]')).to_be_visible()
                shot(page, shots / "settings-zh.png")
                check_targets()
                # About: the running program's version, the website in the language.
                version = server.get("api/settings")["version"]
                equal(text_of(page, '[data-test="version"]'), f"版本 {version}", "version")
                equal(page.get_attribute('[data-test="link-privacy"]', "href"),
                      "https://yueyun.0k.io/privacy/?lang=zh", "privacy link")
                tab(page, "calendar")
                check(not errors, f"page errors: {errors}")
                browser.close()
        finally:
            server.stop()
    print(f"e2e OK — screenshots in {shots}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--shots", type=Path, default=Path("/tmp/opencode/yy/shots"))
    parser.add_argument("--headed", action="store_true")
    args = parser.parse_args()
    if not BINARY.exists():
        print(f"missing {BINARY}: run npm run build then cargo build --release", file=sys.stderr)
        return 2
    run(args.shots, args.headed)
    return 0


if __name__ == "__main__":
    sys.exit(main())
