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


def solo_field(device, label, value, *, only_editor=False):
    def find(nodes):
        visible = [n for n in nodes if centre(n)]
        editors = [n for n in visible if n.get("class") == "android.widget.EditText"]
        if only_editor and len(editors) == 1:
            return editors[0]
        for n in editors:
            if label in (n.get("content-desc", ""), n.get("text", "")):
                return n
        for i, n in enumerate(visible):
            if label in (n.get("text", ""), n.get("content-desc", "")):
                # A web label may be exposed separately immediately before its edit field.
                start = centre(n)
                for following in visible[i+1:i+5]:
                    if following.get("class") == "android.widget.EditText":
                        end = centre(following)
                        if abs(start[0] - end[0]) < 400 and 0 <= end[1] - start[1] < 350:
                            return following
        return None
    field = solo_find(device, find, label)
    require(SAFE_INPUT.fullmatch(value), "Invalid synthetic field value.")
    device.tap(field)
    device.shell("input", "keyevent", "KEYCODE_MOVE_END")
    device.shell("input", "keyevent", *(["KEYCODE_DEL"] * 20))
    device.shell("input", "text", value)
    device.wait(lambda ns: next((n for n in ns if n.get("class") == "android.widget.EditText"
                and n.get("text") == value), None), "typed synthetic field " + label, seconds=12)
    dismiss_solo_keyboard(device)
    time.sleep(.3)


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
    solo_field(device, "Product name", "Native-fixture-soap")
    solo_field(device, "SKU", "870010")
    solo_field(device, "Unit price (\u20b9)", "25")
    solo_field(device, "Opening stock", "3")
    solo_field(device, "Opening unit cost (\u20b9)", "10")
    dismiss_solo_keyboard(device)
    solo_dialog(device, "Add product")
    device.tap(solo_label(device, "Add product", control=True))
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

def run_solo(device, activity):
    # Wider real Android viewport avoids compact hamburger overlay.
    # Only a disposable preflighted AVD is resized.
    device.shell("wm", "size", "1440x1600")
    device.shell("wm", "density", "160")
    device.shell("settings", "put", "secure", "show_ime_with_hard_keyboard", "0")
    time.sleep(2)

    require(device.shell("settings", "get", "global", "airplane_mode_on") == "1",
            "Solo runtime gate requires a fresh AVD in airplane mode.")
    # Airplane mode plus Wi-Fi disabled is the stable, device-level offline
    # assertion. AVDs may retain a stale virtual route entry even though the
    # radios are disabled, which made the older route-string check flaky.
    require(device.shell("settings", "get", "global", "wifi_on") in ("0", "null"),
            "Solo runtime gate requires Wi-Fi disabled on the throwaway AVD.")
    device.launch(activity)
    device.find_label("Working desk")
    solo_route(device, "Overview")
    solo_checkout(device)
    device.shell("am", "force-stop", device.package)
    device.launch(activity)
    device.find_label("Working desk")
    solo_check_records(device)
    print("PASS Solo emulator: offline populated sale/stock persists after restart.")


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
            print("PASS same-package, same-QA-signer upgrade and visible workspace; no application data deletion.")
    finally:
        device.close()


if __name__ == "__main__":
    try:
        main()
    except (KeyError, OSError, RuntimeError, ValueError, subprocess.SubprocessError) as error:
        # Do not print commands with fixture passwords or UI hierarchy dumps.
        raise SystemExit(str(error) if isinstance(error, RuntimeError) else
                         f"Android runtime gate failed ({type(error).__name__}).") from None
