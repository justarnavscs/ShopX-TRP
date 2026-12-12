"""Playwright Chromium checks for the ShopX counter workspace."""
from base64 import b64decode
import os
from playwright.sync_api import expect, sync_playwright

url = os.getenv("SHOPX_TEST_URL", "http://127.0.0.1:8768/")
barcode = "0001234567890"


def open_pos(page):
    page.goto(url + "#pos")
    expect(page.get_by_role("heading", name="Point of sale")).to_be_visible()


def add_product(page, name, sku, stock, price="20.00", code="", category="", photo=False):
    editor = page.get_by_role("dialog")
    editor.get_by_label("Product name").fill(name)
    editor.get_by_label("SKU", exact=True).fill(sku)
    editor.get_by_label("Unit price (₹)").fill(price)
    editor.get_by_label("Opening stock").fill(str(stock))
    editor.get_by_label("Opening unit cost (₹)").fill("4.00")
    if code:
        editor.get_by_label("Barcode").fill(code)
    if category:
        editor.get_by_label("Catalogue category").fill(category)
    if photo:
        pixel=b64decode("iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAGUlEQVR4nGNUSPVkIAUwkaR6VMOohiGlAQCpSQDuQH4UoAAAAABJRU5ErkJggg==")
        editor.get_by_label("Product photo").set_input_files({"name":"fixture.png","mimeType":"image/png","buffer":pixel})
    editor.get_by_role("button", name="Add product", exact=True).click()


def enter_code(page, code):
    field = page.get_by_label("Barcode or SKU")
    field.fill(code)
    field.press("Enter")


def snapshot(page):
    return page.evaluate(
        """async () => (await (await import('./local.mjs')).localRequest('./api/workspace')).workspace"""
    )


def install_camera_simulation(context, deny=False):
    # Simulate device permission and decoded frames. Physical optics are a release gate.
    context.add_init_script(
        """(() => {
          window.cameraChecks = {codes:[], requests:0, stops:0};
          Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {value: async () => {
            cameraChecks.requests++;
            if (window.testPermissionDenied) throw new DOMException('Test denial','NotAllowedError');
            const canvas=document.createElement('canvas');
            canvas.width=640; canvas.height=360;
            const stream=canvas.captureStream(15);
            const track=stream.getVideoTracks()[0], stop=track.stop.bind(track);
            const paint=setInterval(()=>canvas.getContext('2d').fillRect(0,0,20,20),75);
            track.addEventListener('ended',()=>clearInterval(paint));
            track.stop=()=>{ clearInterval(paint); cameraChecks.stops++; stop(); };
            return stream;
          }});
          window.BarcodeDetector=class {
            static async getSupportedFormats(){return ['ean_13'];}
            async detect(){return cameraChecks.codes.map(rawValue=>({rawValue}));}
          };
          window.testPermissionDenied = """ + ("true" if deny else "false") + """;
        })()"""
    )


with sync_playwright() as worker:
    browser = worker.chromium.launch(
        **({"executable_path": os.environ["CHROMIUM_BIN"]} if "CHROMIUM_BIN" in os.environ else {}),
        args=["--no-sandbox"]
    )
    phone = browser.new_context(viewport={"width": 360, "height": 740}, is_mobile=True, has_touch=True,
                                reduced_motion="reduce")
    install_camera_simulation(phone)
    page = phone.new_page()
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    open_pos(page)
    page.get_by_role("button", name="Add first product").click()
    add_product(page, "Counter Soap", "SOAP", 4, code=barcode, category="Essentials", photo=True)
    expect(page.get_by_role("button", name="Counter Soap", exact=False)).to_be_visible()
    expect(page.locator("#catalogue img")).to_be_visible()
    assert snapshot(page)["products"][0]["photo"].startswith("data:image/jpeg;base64,")
    page.locator("#counter-category").select_option("essentials")

    page.get_by_role("button", name="Scan items").click()
    enter_code(page, barcode)
    expect(page.locator("#counter-scan-total")).to_contain_text("1 unit")
    enter_code(page, "0009876543210")
    expect(page.locator("#counter-scan-status")).to_contain_text("No matching product")
    page.get_by_role("button", name="Add this product").click()
    expect(page.get_by_label("Barcode")).to_have_value("0009876543210")
    add_product(page, "Wrapped Tea", "TEA", 2, price="10.00")
    expect(page.get_by_label("Barcode or SKU")).to_have_value("0009876543210")
    enter_code(page, "0009876543210")
    expect(page.locator("#counter-scan-total")).to_contain_text("2 units")

    page.get_by_role("button", name="Start camera").click()
    expect(page.get_by_role("status").filter(has_text="Point at a barcode")).to_be_visible()
    page.evaluate("(code) => cameraChecks.codes=[code]", barcode)
    expect(page.locator("#counter-scan-total")).to_contain_text("3 units")
    page.wait_for_timeout(700)
    expect(page.locator("#counter-scan-total")).to_contain_text("3 units")
    page.get_by_role("button", name="Done scanning").click()
    expect(page.get_by_role("dialog")).to_be_hidden()
    assert page.evaluate("cameraChecks.stops") == 1

    page.reload()
    expect(page.locator("#basket-count")).to_have_text("3 units in basket")
    page.locator("#counter-review").click()
    expect(page.locator("#counter-basket")).to_be_focused()
    page.get_by_label("Customer", exact=True).fill("Browser sale")
    draft = page.evaluate("""() => Object.fromEntries(Object.entries(sessionStorage)
        .filter(([key]) => key.startsWith('shopx.counter.v1.')))""")
    page.get_by_role("button", name="Issue receipt").click()
    expect(page.get_by_role("heading", name="Receipt SX-00001")).to_be_visible()
    record = snapshot(page)
    assert len(record["invoices"]) == 1
    assert record["invoices"][0]["total"] == 5000
    assert [item["stock"] for item in record["products"]] == [2, 1]
    lines = [line for entry in record["journal"] if entry["ref"] == "SX-00001" for line in entry["lines"]]
    assert lines and sum(line[1] for line in lines) == sum(line[2] for line in lines)
    page.get_by_role("button", name="Roll receipt").click()
    expect(page.locator(".roll-58")).to_contain_text("SX-00001")
    page.get_by_role("button", name="80 mm").click()
    expect(page.locator(".roll-80")).to_contain_text("Browser sale")
    page.emulate_media(media="print")
    assert page.locator(".roll-80").is_visible()
    assert page.get_by_role("button", name="Print roll receipt").is_hidden()
    page.emulate_media(media="screen")
    page.keyboard.press("Escape")
    expect(page.get_by_role("dialog")).to_be_hidden()
    assert len(snapshot(page)["invoices"]) == 1
    page.evaluate("(draft) => Object.entries(draft).forEach(([k,v])=>sessionStorage.setItem(k,v))", draft)
    page.reload()
    expect(page.get_by_text("Saved receipt recovered.")).to_be_visible()
    expect(page.locator("#basket-count")).to_have_text("Empty basket")
    assert len(snapshot(page)["invoices"]) == 1

    cart = page.locator("#pos-search")
    cart.fill("SOAP")
    cart.press("Enter")
    expect(page.locator("#basket-count")).to_contain_text("1 unit")
    page.goto(url + "#pos")
    expect(page.locator("#basket-count")).to_contain_text("1 unit")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert not errors, errors
    page.evaluate("navigator.serviceWorker.ready")
    page.wait_for_function("navigator.serviceWorker.controller !== null || caches.keys().then(keys=>keys.some(k=>k.startsWith('shopx-desk-')))")
    page.reload()
    page.wait_for_function("navigator.serviceWorker.controller !== null")
    phone.set_offline(True)
    response = page.reload(wait_until="domcontentloaded")
    assert response.from_service_worker
    expect(page.locator("#basket-count")).to_have_text("1 unit in basket")
    if not page.evaluate("navigator.onLine"):
        expect(page.locator("#offline-notice")).to_be_visible()
    phone.set_offline(False)
    print("Phone emulation · typed, camera, inline catalogue, recovered draft, posting, roll receipt and offline passed")

    restricted = browser.new_context(viewport={"width": 320, "height": 640}, is_mobile=True, has_touch=True)
    install_camera_simulation(restricted, deny=True)
    denied = restricted.new_page()
    open_pos(denied)
    denied.get_by_role("button", name="Scan items").click()
    denied.get_by_role("button", name="Start camera").click()
    expect(denied.get_by_role("status").filter(has_text="permission was denied")).to_be_visible()
    enter_code(denied, barcode)
    expect(denied.locator("#counter-scan-status")).to_contain_text("No matching product")
    assert denied.evaluate("document.documentElement.scrollWidth <= innerWidth")
    print("320 px emulation · denied camera keeps keyboard/manual checkout available")

    desktop = browser.new_context(viewport={"width": 1440, "height": 900})
    first = desktop.new_page()
    open_pos(first)
    first.get_by_role("button", name="Add first product").click()
    add_product(first, "Last piece", "LAST", 1)
    first.get_by_role("button", name="Last piece", exact=False).click()
    second = desktop.new_page()
    open_pos(second)
    second.get_by_role("button", name="Last piece", exact=False).click()
    first.get_by_role("button", name="Issue receipt").click()
    expect(first.get_by_role("heading", name="Receipt SX-00001")).to_be_visible()
    second.get_by_role("button", name="Issue receipt").click()
    expect(second.get_by_role("alert").filter(has_text="another tab")).to_be_visible()
    second.get_by_role("button", name="Refresh stock").click()
    expect(second.get_by_role("button", name="Remove", exact=True)).to_be_visible()
    assert len(snapshot(second)["invoices"]) == 1
    assert snapshot(second)["products"][0]["stock"] == 0
    second.get_by_role("button", name="Switch company").click()
    second.get_by_label("Company name").fill("Other QA company")
    second.get_by_role("button", name="Create company").click()
    expect(second.get_by_role("heading", name="Other QA company")).to_be_visible()
    second.get_by_role("link", name="New sale").click()
    expect(second.locator("#basket-count")).to_have_text("Empty basket")
    second.get_by_role("button", name="Switch company").click()
    second.get_by_role("button", name="My company", exact=True).click()
    second.get_by_role("link", name="New sale").click()
    expect(second.locator("#basket-count")).to_contain_text("1 unit")
    second.get_by_role("button", name="Switch company").click()
    second.get_by_role("button", name="Other QA company", exact=True).click()
    second.get_by_role("link", name="Settings", exact=True).click()
    second.get_by_role("button", name="Delete local company").click()
    second.get_by_label("Confirm company name").fill("Other QA company")
    second.get_by_role("button", name="Permanently delete company").click()
    expect(second.get_by_role("heading", name="My company")).to_be_visible()
    assert len(snapshot(second)["invoices"]) == 1
    print("Desktop Chromium · contention, company-scoped drafts and targeted local deletion passed")
    software = browser.new_context(viewport={"width": 390, "height": 820}, is_mobile=True, has_touch=True)
    software.add_init_script("""(() => {
      window.BarcodeDetector=undefined;
      Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async ()=>{
        // EAN-13 5901234123457, rendered into a live synthetic video frame.
        const bars='101'+'0001011'+'0100111'+'0110011'+'0010011'+'0111101'+'0011101'+
          '01010'+'1100110'+'1101100'+'1000010'+'1011100'+'1001110'+'1000100'+'101';
        const canvas=document.createElement('canvas');
        canvas.width=640; canvas.height=360;
        const ctx=canvas.getContext('2d');
        const paint=()=>{
          ctx.fillStyle='#fff'; ctx.fillRect(0,0,640,360);
          ctx.fillStyle='#000'; [...bars].forEach((v,i)=>{if(v==='1')ctx.fillRect(130+i*4,100,4,160);});
        };
        paint(); setInterval(paint,60);
        return canvas.captureStream(15);
      }});
    })()""")
    fallback=software.new_page()
    open_pos(fallback)
    fallback.get_by_role("button",name="Scan items").click()
    fallback.get_by_role("button",name="Start camera").click()
    expect(fallback.locator("#counter-scan-status")).to_contain_text("5901234123457")
    print("Software fallback decodes an EAN-13 camera frame without native BarcodeDetector")
    browser.close()
