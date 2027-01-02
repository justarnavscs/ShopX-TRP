#!/usr/bin/env python3
# SPDX-License-Identifier: MIT OR Apache-2.0
"""Exercise exact APKs on a disposable AOSP emulator. Never publishes an artifact."""
import argparse
import contextlib
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import ssl
import stat
import subprocess
import time
from urllib.parse import urlsplit
import uuid
import xml.etree.ElementTree as ET

PACKAGE = re.compile(r"[a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z][a-zA-Z0-9_]*)+")
SAFE_INPUT = re.compile(r"[A-Za-z0-9@.:/_-]{1,200}")
BOUNDS = re.compile(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]")


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def byte_digest(path):
    with path.open("rb") as blob:
        return hashlib.file_digest(blob, "sha256").hexdigest()


class Emulator:
    def __init__(self, serial, package):
        self.serial = serial
        self.package = package
        self.xml = f"/data/local/tmp/shopx-fixture-{uuid.uuid4().hex}.xml"

    def result(self, *args, timeout=20, check=True):
        return subprocess.run(["adb", "-s", self.serial, *args], check=check,
                              timeout=timeout, capture_output=True, text=True)

    def adb(self, *args, timeout=20, check=True):
        return self.result(*args, timeout=timeout, check=check).stdout.strip()

    def shell(self, *args, timeout=20):
        return self.adb("shell", *args, timeout=timeout)

    def preflight(self):
        require(os.environ.get("SHOPX_DISPOSABLE_EMULATOR") == "1", "Require a dedicated throwaway emulator.")
        require(re.fullmatch(r"emulator-[0-9]{4,5}", self.serial), "Do not target physical or remote devices.")
        require(self.adb("get-state") == "device", "Emulator must be running.")
        require(self.shell("getprop", "ro.kernel.qemu") == "1", "Not a recognized Android emulator.")
        require(self.shell("getprop", "sys.boot_completed") == "1", "Wait for Android to finish booting.")
        pkg = self.result("shell", "pm", "path", self.package, check=False)
        require(not pkg.stdout.strip() and not pkg.stderr.strip() and pkg.returncode in (0, 1),
                "Application already exists or could not be checked. Use a fresh AVD; never wipe a device.")
        self.shell("input", "keyevent", "82")  # Dismiss the disposable AVD lock screen.

    def launch(self, activity):
        out = self.shell("am", "start", "-W", "-n", f"{self.package}/{activity}", timeout=35)
        require("Error" not in out and "Exception" not in out, "Launcher did not start the requested app.")

    def ui(self):
        self.shell("uiautomator", "dump", self.xml, timeout=15)
        data = self.adb("exec-out", "cat", self.xml, timeout=6)
        return list(ET.fromstring(data).iter("node"))

    def is_visible_app(self, nodes):
        return any(n.get("package") == self.package for n in nodes)

    def wait(self, finder, description, seconds=40):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            try:
                nodes = self.ui()
                if self.is_visible_app(nodes):
                    found = finder(nodes)
                    if found is not None:
                        return found
            except (ET.ParseError, subprocess.SubprocessError):
                pass
            time.sleep(.3)
        raise RuntimeError("Expected app UI was not found: " + description)

    def find_label(self, label, *, contains=False, control=False):
        def matches(node):
            return any((label.casefold() in value.casefold() if contains else label.casefold() == value.casefold())
                       for value in (node.get("text", ""), node.get("content-desc", "")))
        return self.wait(lambda ns: next((n for n in ns if matches(n) and centre(n) and
                          (not control or n.get("clickable") == "true" or
                           n.get("class") == "android.widget.Button")), None), label)

    def editors(self, count):
        def visible(nodes):
            fields = [n for n in nodes if n.get("class") == "android.widget.EditText" and centre(n)]
            fields.sort(key=lambda n: centre(n)[1])
            return fields if len(fields) == count else None
        return self.wait(visible, f"{count} visible editable field(s)")

    def tap(self, node):
        position = centre(node)
        require(position, "Requested control has no touch target.")
        self.shell("input", "tap", *(str(v) for v in position))

    def fill_empty(self, node, value):
        require(SAFE_INPUT.fullmatch(value), "Fixture value contains characters the ADB input gate does not permit.")
        self.tap(node)
        self.shell("input", "text", value)

    def close(self):
        with contextlib.suppress(subprocess.SubprocessError):
            self.adb("shell", "rm", "-f", self.xml, check=False)


def centre(node):
    box = BOUNDS.fullmatch(node.get("bounds", ""))
    if box:
        a, b, c, d = map(int, box.groups())
        if a < c and b < d:
            return ((a+c)//2, (b+d)//2)
    return None


def manifest(apk, package):
    sdk = Path(os.environ["ANDROID_BUILD_TOOLS"])
    lines = subprocess.run([str(sdk / "aapt2"), "dump", "badging", str(apk)],
                           capture_output=True, check=True, text=True, timeout=10).stdout
    match_package = re.search(r"^package: name='([^']+)'", lines, re.MULTILINE)
    activity = re.search(r"^launchable-activity: name='([.A-Za-z0-9_$]+)'", lines, re.MULTILINE)
    require(match_package and match_package[1] == package and activity,
            "APK identity or launchable activity does not match.")
    return activity[1]


def load_fixture(ready):
    require(ready.is_file() and stat.S_IMODE(ready.stat().st_mode) == 0o600,
            "Fixture ready file must be private (0600).")
    data = json.loads(ready.read_text())
    url = urlsplit(data.get("origin", ""))
    require(data.get("schema") == "shopx-android-fixture-v1" and url.scheme == "https" and
            url.hostname == "10.0.2.2" and url.port and not (url.path or url.query or url.fragment or
            url.username or url.password) and data.get("email") == "cashier@example.test",
            "Android Team gate uses only its private local synthetic server.")
    require(all(re.fullmatch(r"[a-f0-9]{32}", data.get(key, "")) for key in ("staffPassword", "ownerPassword")),
            "Invalid generated fixture credentials.")
    return data, url


def owner_state(data, url):
    # TLS still validates against the just-created fixture CA. Host must match Team's configured origin.
    conn = http.client.HTTPSConnection("127.0.0.1", url.port, timeout=8,
                                       context=ssl.create_default_context(cafile=data["caPath"]))
    try:
        conn.connect()
        conn.request("POST", "/api/auth/login",
                     json.dumps({"email": "owner@example.test", "password": data["ownerPassword"]}),
                     {"Content-Type": "application/json", "Origin": data["origin"], "Host": url.netloc})
        res = conn.getresponse()
        res.read()
        header = res.getheader("Set-Cookie", "")
        cookie = header.split(";", 1)[0]
        require(res.status == 200 and cookie.startswith("__Host-shopx=") and
                "Secure" in header and "HttpOnly" in header, "Owner fixture session failed.")
        conn.request("GET", "/api/workspace", headers={"Cookie": cookie, "Host": url.netloc})
        res = conn.getresponse()
        require(res.status == 200, "Owner could not read the isolated fixture.")
        return json.loads(res.read())["workspace"]
    finally:
        conn.close()


def run_team(device, activity, ready):
    data, url = load_fixture(ready)
    before = owner_state(data, url)
    require(not before["invoices"] and next(p for p in before["products"] if p["sku"] == data["sku"])
            ["stock"] == data["startingStock"], "Team fixture must be unused.")
    device.launch(activity)
    device.find_label("Team server address")
    device.fill_empty(device.editors(1)[0], data["origin"])
    device.tap(device.find_label("Connect securely", control=True))
    device.find_label("Sign in to ShopX")
    first, _ = device.editors(2)
    device.fill_empty(first, data["email"])
    # Refetch both fields: the native keyboard may reposition the second field.
    device.fill_empty(device.editors(2)[1], data["staffPassword"])
    device.tap(device.find_label("Sign in to ShopX", control=True))
    device.find_label("Point of sale")
    device.tap(device.find_label(data["productName"], contains=True))
    device.tap(device.find_label("Issue receipt", control=True))
    device.find_label("Receipt SX-00001")
    after = owner_state(data, url)
    require(len(after["invoices"]) == 1 and after["invoices"][0]["total"] == data["totalPaise"],
            "Owner did not see the exact cashier receipt.")
    require(next(p for p in after["products"] if p["sku"] == data["sku"])
            ["stock"] == data["startingStock"] - 1, "Owner did not see the expected shared stock change.")
    device.shell("am", "force-stop", device.package)
    device.launch(activity)
    device.find_label("Point of sale")
    print("PASS Team emulator: exact APK, TLS sign-in, cashier receipt, shared owner stock, restart.")


def dismiss_solo_keyboard(device):
    # Observe native IME visibility rather than relying on a fixed Back press.
    def shown():
        nodes = device.ui()
        if any("inputmethod" in n.get("package", "").casefold() for n in nodes if centre(n)):
            return True
        dump = device.shell("dumpsys", "input_method")
        if re.search(r"\bmInputShown\s*=\s*true\b", dump):
            return True
        windows = device.shell("dumpsys", "window")
        return bool(re.search(r"(?:type=ime|mType=ime)[^\n]*(?:visible=true|mVisible=true)", windows, re.I))
    if shown():
        device.shell("input", "keyevent", "4")
        time.sleep(.5)
        require(not shown(), "Native keyboard remains visible after Back; refuse swipe over IME.")


def scroll_solo(device, down=True):
    dismiss_solo_keyboard(device)
    sizes = re.findall(r"(\d+)x(\d+)", device.shell("wm", "size"))
    require(sizes, "Unable to determine disposable emulator screen size.")
    width, height = map(int, sizes[-1])
    start, end = (72, 30) if down else (30, 72)
    device.shell("input", "swipe", str(width // 2), str(height * start // 100),
                 str(width // 2), str(height * end // 100), "350")
    time.sleep(.3)


def solo_find(device, finder, label, *, down=True):
    # Inspect the actual accessibility tree, with bounded swipes for below-fold controls.
    for _ in range(9):
        try:
            return device.wait(finder, label, seconds=4)
        except RuntimeError:
            scroll_solo(device, down)
    # This harness targets only a fresh throwaway emulator with synthetic records.
    with contextlib.suppress(Exception):
        nodes = device.ui()
        labels = [(n.get("class"), n.get("text", "")[:100], n.get("content-desc", "")[:100])
                  for n in nodes if n.get("package") == device.package and centre(n)
                  and (n.get("text") or n.get("content-desc"))]
        print("Solo synthetic UI labels at failed step:", json.dumps(labels[:45], ensure_ascii=True))
    raise RuntimeError("Solo checkout did not expose expected control: " + label)


def solo_label(device, label, *, contains=False, control=False, down=True):
    def find(nodes):
        for n in nodes:
            if not centre(n):
                continue
            values = (n.get("text", ""), n.get("content-desc", ""))
            if any(label in v if contains else label == v for v in values):
                if not control or n.get("clickable") == "true" or n.get("class") == "android.widget.Button":
                    return n
        return None
    return solo_find(device, find, label, down=down)


def focused_dialog_control(device, label, previous=None):
    # Hardware Tab advances real WebView focus. A focused app node, and not
    # the IME window or old focus, must be observed before any synthetic input.
    def find(nodes):
        if not any(n.get("class") == "android.app.Dialog" and n.get("text") == "Add product" for n in nodes):
            return None
        candidates = [n for n in nodes if n.get("package") == device.package and
                      n.get("focused") == "true" and centre(n) and
                      n.get("class") in ("android.widget.EditText", "android.widget.Button", "android.widget.TextView")]
        if len(candidates) != 1:
            return None
        n = candidates[0]
        signature = (n.get("class"), n.get("text"), n.get("content-desc"), n.get("bounds"))
        return n if signature != previous else None
    try:
        return device.wait(find, "focused product control: " + label, seconds=12)
    except RuntimeError:
        with contextlib.suppress(Exception):
            print("Synthetic focused-control diagnostic:", json.dumps([
                [n.get("class"), n.get("text", "")[:60], n.get("content-desc", "")[:60], n.get("bounds")]
                for n in device.ui() if n.get("package") == device.package and n.get("focused") == "true"
            ][:8], ensure_ascii=True), flush=True)
        raise


def focus_signature(node):
    return (node.get("class"), node.get("text"), node.get("content-desc"), node.get("bounds"))


def fill_focused(device, label, expected, value, node):
    require(node.get("class") == "android.widget.EditText", "Unexpected focused control for " + label)
    # Existing values are verified before editing, including default numeric
    # values. Empty text inputs may expose their accessible name instead.
    require(node.get("text", "") in expected or node.get("text") == label,
            "Unexpected initial value in focused " + label)
    require(SAFE_INPUT.fullmatch(value), "Invalid synthetic field value.")
    device.shell("input", "keyevent", "KEYCODE_MOVE_END")
    device.shell("input", "keyevent", *(["KEYCODE_DEL"] * 20))
    device.shell("input", "text", value)
    result = focused_dialog_control(device, label)
    require(result.get("class") == "android.widget.EditText" and result.get("text") == value,
            "Focused synthetic input was not applied to " + label)
    print("Verified focused synthetic field:", label, flush=True)
    return result


def advance_focus(device, previous, label, expected_class):
    device.shell("input", "keyevent", "KEYCODE_TAB")
    result = focused_dialog_control(device, label, previous=focus_signature(previous))
    require(result.get("class") in expected_class, "Unexpected focus class at " + label)
    # The ordered form fields are pinned to this exact candidate. Reject
    # another explicit accessible label instead of typing into a wrong control.
    desc = result.get("content-desc", "")
    explicit = ("Product name", "SKU", "Barcode", "Category", "Product photo",
                "Unit price (₹)", "Tax rate (%)", "Reorder at (units)", "Opening stock",
                "Opening unit cost (₹)", "Add product")
    if desc in explicit:
        require(desc == label, "Unexpected accessible focus label at " + label)
    return result


def fill_product_with_tab(device):
    # The initial accessible input is selected once; all subsequent input uses
    # verified native focus and the form's exact tab order. Never press Back
    # (which could close the modal/activity) or swipe across an IME.
    editors = [n for n in device.ui() if n.get("class") == "android.widget.EditText"
               and n.get("package") == device.package and centre(n)]
    require(editors, "No visible product fields")
    device.tap(editors[0])
    node = focused_dialog_control(device, "Product name")
    node = fill_focused(device, "Product name", ("",), "Native-fixture-soap", node)
    edit = ("android.widget.EditText",)
    node = advance_focus(device, node, "SKU", edit)
    node = fill_focused(device, "SKU", ("",), "870010", node)
    node = advance_focus(device, node, "Barcode", edit)
    require(node.get("text", "") in ("", "Barcode"), "Unexpected barcode value")
    node = advance_focus(device, node, "Category", edit)
    require(node.get("text", "") in ("", "Category"), "Unexpected category value")
    node = advance_focus(device, node, "Product photo", ("android.widget.Button", "android.widget.TextView"))
    node = advance_focus(device, node, "Unit price (₹)", edit)
    node = fill_focused(device, "Unit price (₹)", ("0.00", "0"), "25", node)
    node = advance_focus(device, node, "Tax rate (%)", edit)
    require(node.get("text", "") in ("0.00", "0", "Tax rate (%)"), "Unexpected tax value")
    node = advance_focus(device, node, "Reorder at (units)", edit)
    require(node.get("text", "") in ("5", "Reorder at (units)"), "Unexpected reorder value")
    node = advance_focus(device, node, "Opening stock", edit)
    node = fill_focused(device, "Opening stock", ("0",), "3", node)
    node = advance_focus(device, node, "Opening unit cost (₹)", edit)
    node = fill_focused(device, "Opening unit cost (₹)", ("0.00", "0"), "10", node)
    node = advance_focus(device, node, "Add product", ("android.widget.Button",))
    require("Add product" in (node.get("text"), node.get("content-desc")),
            "Refuse submitting an unknown focused button")
    device.shell("input", "keyevent", "KEYCODE_ENTER")

def solo_check_records(device):
    solo_label(device, "SX-00001", contains=True)
    solo_label(device, "\u20b925.00", contains=True)
    solo_label(device, "New sale", control=True, down=False)
    device.tap(solo_label(device, "New sale", control=True, down=False))
    solo_route(device, "Point of sale")
    solo_label(device, "870010 \u00b7 2 in stock", contains=True)


def solo_route(device, route):
    device.wait(lambda ns: next((n for n in ns if n.get("class") == "android.webkit.WebView"
                and n.get("text", "").startswith(route + " · ")
                and not any(d.get("class") == "android.app.Dialog" for d in ns)), None),
                "unobstructed " + route + " route", seconds=25)


def solo_dialog(device, name):
    device.wait(lambda ns: next((n for n in ns if n.get("class") == "android.app.Dialog"
                and n.get("text") == name), None), "specific dialog " + name, seconds=20)


def solo_checkout(device):
    # Inventory-first route; do not use scanner's refocusing callback or the
    # missing-product action that both previous attempts could not reach.
    device.tap(solo_label(device, "Inventory", control=True))
    solo_route(device, "Inventory")
    # Inventory heading and its primary action establish navigation; the
    # explanatory paragraph may be split into separate accessibility nodes.
    device.tap(solo_label(device, "Add product", control=True, down=False))
    solo_dialog(device, "Add product")
    fill_product_with_tab(device)
    solo_route(device, "Inventory")
    solo_label(device, "Native-fixture-soap", contains=True)
    # The catalogue button for the fixture displays the SKU & exact stock.
    device.tap(solo_label(device, "New sale", control=True, down=False))
    solo_route(device, "Point of sale")
    solo_label(device, "870010 \u00b7 3 in stock", contains=True)
    device.tap(solo_label(device, "Native-fixture-soap", contains=True, control=True))
    solo_label(device, "1 unit in basket", contains=True)
    solo_route(device, "Point of sale")
    device.tap(solo_label(device, "Issue receipt", control=True))
    solo_label(device, "Receipt SX-00001", contains=True)
    solo_label(device, "\u20b925.00", contains=True)
    print("PASS actual Solo offline synthetic checkout: SX-00001, INR 25.00.")

def wait_solo_offline(device, seconds=60):
    # Radio shutdown is asynchronous. Never treat airplane mode or a route
    # query error alone as proof: require disabled radios AND explicit
    # unreachable external IPv4 and IPv6 destinations in three samples.
    # Route lookup is local and sends no packets to those destinations.
    deadline = time.monotonic() + seconds
    consecutive = 0
    last = None
    while time.monotonic() < deadline:
        airplane = device.shell("settings", "get", "global", "airplane_mode_on", timeout=5) == "1"
        wifi_off = device.shell("settings", "get", "global", "wifi_on", timeout=5) == "0"
        data_off = device.shell("settings", "get", "global", "mobile_data", timeout=5) == "0"
        unreachable = []
        for family, destination in (("-4", "1.1.1.1"), ("-6", "2606:4700:4700::1111")):
            route = device.result("shell", "ip", family, "route", "get", destination,
                                  check=False, timeout=5)
            unreachable.append(route.returncode != 0 and
                               "network is unreachable" in (route.stdout + route.stderr).casefold())
        last = (airplane, wifi_off, data_off, *unreachable)
        consecutive = consecutive + 1 if all(last) else 0
        if consecutive == 3:
            print("PASS Solo offline gate: airplane mode, disabled Wi-Fi/data, IPv4/IPv6 routes unreachable in three consecutive samples.")
            return
        time.sleep(1)
    raise RuntimeError(f"Solo offline gate failed closed after {seconds}s: airplane={last[0]}, "
                       f"wifi_off={last[1]}, data_off={last[2]}, "
                       f"ipv4_unreachable={last[3]}, ipv6_unreachable={last[4]}.")


def run_solo(device, activity):
    # Wider real Android viewport avoids compact hamburger overlay.
    # Only a disposable preflighted AVD is resized.
    device.shell("wm", "size", "1440x1600")
    device.shell("wm", "density", "160")
    device.shell("settings", "put", "secure", "show_ime_with_hard_keyboard", "0")
    time.sleep(2)

    wait_solo_offline(device)
    device.launch(activity)
    device.find_label("Working desk")
    solo_route(device, "Overview")
    solo_checkout(device)
    wait_solo_offline(device)
    device.shell("am", "force-stop", device.package)
    device.launch(activity)
    device.find_label("Working desk")
    solo_check_records(device)
    wait_solo_offline(device)
    print("PASS Solo emulator: offline populated sale/stock persists after restart.")


def saf_state(device, stage):
    # Only allowlisted synthetic UI state booleans. Never print raw dumps,
    # document URIs, input fields, passwords, or the file content.
    windows = device.shell("dumpsys", "activity", "activities")
    resumed = [line for line in windows.splitlines() if "mResumedActivity:" in line or "topResumedActivity=" in line]
    try:
        nodes = device.ui()
    except (ET.ParseError, subprocess.SubprocessError):
        nodes = []
    picker = [n for n in nodes if n.get("package","").endswith(".documentsui")]
    save = [n for n in picker if n.get("text","").casefold() == "save" and centre(n)]
    state = {
        "app_resumed": any(device.package + "/" in line for line in resumed),
        "picker_resumed": any(".documentsui/" in line for line in resumed),
        "app_ui": device.is_visible_app(nodes),
        "picker_ui": bool(picker),
        "save_visible": bool(save),
        "save_enabled": any(n.get("enabled") == "true" and n.get("clickable") == "true" for n in save),
        "filename_focused": any(n.get("class") == "android.widget.EditText" and n.get("focused") == "true" for n in picker),
        "confirm_visible": any(n.get("text","").casefold() in ("replace", "ok", "cancel") and centre(n) for n in picker),
    }
    print("SAF " + stage + ": " + json.dumps(state, sort_keys=True), flush=True)
    return state


def saf_find(device, label, *, control=False, seconds=40):
    # Native DocumentsUI intentionally does not expose the ShopX WebView.
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        nodes = device.ui()
        for n in nodes:
            if n.get("package", "").endswith(".documentsui") and centre(n):
                if label.casefold() in (n.get("text", "").casefold(), n.get("content-desc", "").casefold()) and n.get("enabled") == "true":
                    if not control or n.get("clickable") == "true" or n.get("class") == "android.widget.Button":
                        return n
        time.sleep(.3)
    saf_state(device, "control-not-found")
    raise RuntimeError("Expected Android document picker control: " + label)


def fill_backup_pass(device, number, password):
    fields = device.editors(number)
    require(fields and all(n.get("package") == device.package and n.get("password") == "true" for n in fields),
            "Expected synthetic backup password editors")
    device.tap(fields[0])
    device.shell("input", "keyevent", "KEYCODE_MOVE_END")
    device.shell("input", "keyevent", *(["KEYCODE_DEL"] * 32))
    device.shell("input", "text", password)
    if number == 2:
        device.shell("input", "keyevent", "KEYCODE_TAB")
        device.wait(lambda ns: next((n for n in ns if n.get("package") == device.package and
                    n.get("class") == "android.widget.EditText" and n.get("password") == "true" and
                    n.get("focused") == "true" and centre(n)), None), "focused confirmation passphrase")
        device.shell("input", "text", password)



def solo_cancel_native_export(device, activity):
    # Diagnostic-only test, deliberately does not qualify actual Save/restore.
    # All data is a generated one-receipt fixture on the preflighted AVD.
    phrase = "ShopX-fixture-restore-2026"
    name = "shopx-encrypted-backup.json"
    before_files = device.shell("ls", "/sdcard/Download").splitlines()
    require(name not in before_files, "Unexpected existing synthetic fixture file")
    device.tap(solo_label(device, "Settings", control=True, down=False))
    solo_route(device, "Settings")
    device.tap(solo_label(device, "Save encrypted backup", control=True))
    solo_dialog(device, "Encrypted local backup")
    fill_backup_pass(device, 2, phrase)
    device.shell("input", "keyevent", "KEYCODE_TAB")
    device.shell("input", "keyevent", "KEYCODE_ENTER")

    def verify_picker(stage):
        # Activity-manager may still report the departing app while
        # UIAutomator sees DocumentsUI. Require two stable samples before Back.
        consecutive = 0
        deadline = time.monotonic() + 30
        for attempt in range(12):
            if time.monotonic() >= deadline:
                break
            state = saf_state(device, stage + "-settle-" + str(attempt))
            ready = (state["picker_resumed"] and state["picker_ui"] and
                     not state["app_resumed"] and not state["app_ui"] and
                     state["save_visible"] and state["save_enabled"])
            consecutive = consecutive + 1 if ready else 0
            if consecutive == 2:
                return
            time.sleep(1)
        raise RuntimeError("Expected two stable resumed DocumentsUI samples before cancellation")

    def cancel_picker(stage):
        verify_picker(stage)
        device.shell("input", "keyevent", "KEYCODE_BACK")
        for attempt in range(8):
            state = saf_state(device, stage + "-return-" + str(attempt))
            if state["app_resumed"] and state["app_ui"] and not state["picker_ui"]:
                break
            time.sleep(2)
        else:
            raise RuntimeError("Native Back did not return from picker to app")
        # Cancelled native operation resolves null, leaves the modal open and
        # re-enables Submit. Absence of a toast alone is not sufficient.
        solo_dialog(device, "Encrypted local backup")
        button = device.find_label("Choose save location", control=True)
        require(button.get("enabled") == "true", "Cancelled backup did not re-enable retry")
        require(not any("Encrypted file written" in n.get("text", "") or
                        "Encrypted file written" in n.get("content-desc", "")
                        for n in device.ui()), "Cancelled backup misleadingly reports success")
        require(device.shell("ls", "/sdcard/Download").splitlines() == before_files,
                "Unexpected change to disposable Downloads after cancellation")

    cancel_picker("cancel-first")
    print("PASS Solo native picker cancellation: app resumed, no save success, retry available.", flush=True)
    # Retry via actual existing enabled button, not a fake activity result.
    device.tap(device.find_label("Choose save location", control=True))
    cancel_picker("cancel-retry")
    print("PASS Solo retry opened another real picker and cancellation returned.", flush=True)
    device.tap(device.find_label("Close dialog", control=True))
    solo_route(device, "Settings")
    device.tap(solo_label(device, "Accounting", control=True, down=False))
    solo_route(device, "Accounting")
    solo_label(device, "SX-00001", contains=True)
    solo_label(device, "₹25.00", contains=True)
    device.tap(solo_label(device, "Point of sale", control=True, down=False))
    solo_route(device, "Point of sale")
    solo_label(device, "870010 · 2 in stock", contains=True)
    device.shell("am", "force-stop", device.package)
    device.launch(activity)
    device.find_label("Working desk")
    solo_check_records(device)
    wait_solo_offline(device)
    print("PASS Solo cancelled backups: receipt, stock and restart preserved.", flush=True)
    # Fail closed: a green Verify Android workflow is not intended to certify
    # full restoration merely because this distinct cancellation test passes.
    raise RuntimeError("Cancellation diagnostic completed; actual Save and restore are unqualified.")


def solo_native_backup(device, activity):
    # Executed ONLY after exact installed synthetic checkout/restart and
    # on the preflighted disposable emulator. Never signs into Drive.
    phrase = "ShopX-fixture-restore-2026"
    filename = "shopx-encrypted-backup.json"
    destination = "/sdcard/Download/" + filename
    require(not device.shell("ls", "/sdcard/Download").splitlines().count(filename),
            "Unexpected existing synthetic fixture filename")
    device.tap(solo_label(device, "Settings", control=True, down=False))
    solo_route(device, "Settings")
    device.tap(solo_label(device, "Save encrypted backup", control=True))
    solo_dialog(device, "Encrypted local backup")
    fill_backup_pass(device, 2, phrase)
    device.shell("input", "keyevent", "KEYCODE_TAB")
    device.shell("input", "keyevent", "KEYCODE_ENTER")
    # Native picker opens by ACTION_CREATE_DOCUMENT. Explicitly select
    # Downloads, verify the synthetic name and activate its focused Save control.
    device.tap(saf_find(device, "Show roots"))
    device.tap(saf_find(device, "Downloads"))
    nodes = device.ui()
    fields = [n for n in nodes if n.get("package","").endswith(".documentsui") and
              n.get("class") == "android.widget.EditText" and centre(n)]
    require(len(fields) == 1, "Expected native file name input")
    require(fields[0].get("text") in (filename, filename.removesuffix(".json")),
            "Unexpected native default backup name")
    before = saf_state(device, "before-save")
    require(before["picker_ui"] and before["save_enabled"], "Native Save control is not visibly enabled")
    save = saf_find(device, "Save", control=True)
    require(save.get("clickable") == "true" and save.get("enabled") == "true",
            "Expected enabled clickable Save control")
    # Use actual hardware focus instead of another coordinate tap. The prior
    # draft showed DocumentsUI staying resumed after a visible Save tap.
    # Pin the native picker package and resource ID to the observed control;
    # do not activate any other item, even if it has a similar label.
    save_id = save.get("resource-id", "")
    picker_package = save.get("package", "")
    require(picker_package.endswith(".documentsui") and
            save_id.startswith(picker_package + ":id/"), "Native Save resource identity missing")
    focused = False
    for attempt in range(13):
        nodes = device.ui()
        candidate = [n for n in nodes if n.get("package") == picker_package and
                     n.get("resource-id") == save_id and
                     n.get("text", "").casefold() == "save" and centre(n) and
                     n.get("focused") == "true" and n.get("enabled") == "true" and
                     n.get("clickable") == "true"]
        state = saf_state(device, "keyboard-focus-" + str(attempt))
        require(state["picker_resumed"] and not state["app_resumed"],
                "Unexpected resumed activity during native focus navigation")
        focused = len(candidate) == 1
        print("SAF keyboard target focused:", focused, flush=True)
        if focused:
            break
        if attempt < 12:
            device.shell("input", "keyevent", "KEYCODE_TAB")
    require(focused, "Native Save did not receive verified keyboard focus within 12 Tab presses")
    # Revalidate the exact focused enabled Save control immediately before
    # one keyboard activation. Never force-return or inject a result.
    require(any(n.get("package") == picker_package and n.get("resource-id") == save_id and
                n.get("text", "").casefold() == "save" and n.get("focused") == "true" and
                n.get("enabled") == "true" and n.get("clickable") == "true" and centre(n)
                for n in device.ui()), "Native Save focus changed before activation")
    device.shell("input", "keyevent", "KEYCODE_ENTER")
    # Distinguish DocumentsUI which remains resumed from an app which has
    # resumed but has not exposed its WebView UI. Never force-return.
    resumed = False
    for attempt in range(6):
        state = saf_state(device, "after-save-" + str(attempt))
        if state["app_resumed"] and state["app_ui"] and not state["picker_ui"]:
            resumed = True
            break
        time.sleep(2)
    require(resumed, "SAF Save did not return to resumed app; inspect allowlisted states")
    deadline = time.monotonic() + 45
    raw = None
    previous = None
    envelope = None
    while time.monotonic() < deadline:
        result = device.result("exec-out", "cat", destination, timeout=10, check=False)
        candidate = result.stdout
        if result.returncode == 0 and not result.stderr.strip() and candidate:
            try:
                parsed = json.loads(candidate)
                if isinstance(parsed, dict) and previous == candidate:
                    raw, envelope = candidate, parsed
                    break
                previous = candidate
            except (ValueError, TypeError):
                previous = None
        else:
            previous = None
        time.sleep(1)
    require(raw is not None and envelope is not None,
            "Fresh local Downloads file never contained stable valid JSON after native Save")
    print("Native Downloads file stable; bytes:", len(raw.encode("utf-8")), flush=True)
    require(envelope.get("format") == "shopx-trp-encrypted-v1" and
            all(isinstance(envelope.get(k), str) and envelope[k] for k in ("salt","iv","data")) and
            "Native-fixture-soap" not in raw and "SX-00001" not in raw,
            "Native backup was not an encrypted envelope")
    print("PASS native Android SAF encrypted file written to Downloads.", flush=True)
    # Restore from the same native file, not a WebView injection.
    device.tap(solo_label(device, "Open encrypted backup", control=True))
    device.tap(saf_find(device, "Show roots"))
    device.tap(saf_find(device, "Downloads"))
    device.tap(saf_find(device, filename))
    solo_dialog(device, "Unlock encrypted backup")
    fill_backup_pass(device, 1, "ShopX-fixture-wrong-2026")
    device.shell("input", "keyevent", "KEYCODE_TAB")
    device.shell("input", "keyevent", "KEYCODE_ENTER")
    device.find_label("The passphrase is incorrect or the backup has been changed.", contains=True)
    solo_dialog(device, "Unlock encrypted backup")
    print("PASS native Android SAF wrong passphrase rejected before import.", flush=True)
    fill_backup_pass(device, 1, phrase)
    device.shell("input", "keyevent", "KEYCODE_TAB")
    device.shell("input", "keyevent", "KEYCODE_ENTER")
    solo_dialog(device, "Confirm workspace import")
    device.find_label("1 product", contains=True)
    device.find_label("1 receipt", contains=True)
    device.tap(solo_label(device, "Import this backup", control=True))
    solo_route(device, "Overview")
    device.find_label("Backup restored as a separate company.", contains=True)
    device.tap(solo_label(device, "Point of sale", control=True, down=False))
    solo_route(device, "Point of sale")
    solo_label(device, "870010 · 2 in stock", contains=True)
    device.shell("am", "force-stop", device.package)
    device.launch(activity)
    device.find_label("Working desk")
    device.tap(solo_label(device, "Accounting", control=True, down=False))
    solo_route(device, "Accounting")
    solo_label(device, "SX-00001", contains=True)
    solo_label(device, "₹25.00", contains=True)
    device.tap(solo_label(device, "Point of sale", control=True, down=False))
    solo_route(device, "Point of sale")
    solo_label(device, "870010 · 2 in stock", contains=True)
    print("PASS native Android SAF separate-company restore, receipt and stock after restart.", flush=True)
    device.shell("rm", "-f", destination)



def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("edition", choices=["solo", "team"])
    parser.add_argument("--serial", required=True)
    parser.add_argument("--package", required=True)
    parser.add_argument("--apk", required=True, type=Path)
    parser.add_argument("--sha256", required=True)
    parser.add_argument("--team-ready", type=Path)
    parser.add_argument("--upgrade-apk", type=Path)
    parser.add_argument("--upgrade-sha256")
    args = parser.parse_args()
    require(PACKAGE.fullmatch(args.package) and re.fullmatch(r"[a-f0-9]{64}", args.sha256),
            "Supply the expected app ID and exact APK SHA-256.")
    require((args.edition == "team") == bool(args.team_ready), "Only Team requires its local fixture ready file.")
    require(byte_digest(args.apk) == args.sha256, "APK checksum does not match the intended artifact.")
    require(bool(args.upgrade_apk) == bool(args.upgrade_sha256), "Supply both upgrade APK and digest.")
    activity = manifest(args.apk, args.package)
    if args.upgrade_apk:
        require(byte_digest(args.upgrade_apk) == args.upgrade_sha256, "Upgrade digest mismatch.")
        require(manifest(args.upgrade_apk, args.package) == activity, "Upgrade activity changed.")
    device = Emulator(args.serial, args.package)
    device.preflight()
    try:
        installed = device.adb("install", "--no-streaming", str(args.apk), timeout=90)
        require(installed.splitlines()[-1] == "Success", "Fresh installation failed.")
        if args.edition == "team":
            run_team(device, activity, args.team_ready)
        else:
            run_solo(device, activity)
        if args.upgrade_apk:
            data, url = load_fixture(args.team_ready) if args.edition == "team" else (None, None)
            before = owner_state(data, url) if data else None
            device.shell("am", "force-stop", device.package)
            upgraded = device.adb("install", "-r", "--no-streaming", str(args.upgrade_apk), timeout=90)
            require(upgraded.splitlines()[-1] == "Success", "Same-signer upgrade failed.")
            device.launch(activity)
            device.find_label("Point of sale" if data else "Working desk")
            if data:
                require(owner_state(data, url) == before, "Shared company changed during client upgrade.")
            else:
                solo_check_records(device)
                wait_solo_offline(device)
            print("PASS same-package, same-QA-signer upgrade and visible workspace; no application data deletion.")
        if args.edition == "solo":
            solo_cancel_native_export(device, activity)
            wait_solo_offline(device)
    finally:
        device.close()


if __name__ == "__main__":
    try:
        main()
    except (KeyError, OSError, RuntimeError, ValueError, subprocess.SubprocessError) as error:
        # Do not print commands with fixture passwords or UI hierarchy dumps.
        raise SystemExit(str(error) if isinstance(error, RuntimeError) else
                         f"Android runtime gate failed ({type(error).__name__}).") from None
