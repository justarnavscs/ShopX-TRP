# ShopX TRP

ShopX is a standalone, account-free retail ERP with an original interface. It uses the browser's IndexedDB for each company and Rust WebAssembly for paise rounding, ledger arithmetic and returns allocation. Business records remain on the device. Each company has its own book and numbering sequences. Open **Companies** to move from the sample company to a blank one.

## Run and verify

Use Node.js 24 or newer for the automated checks. Run `node --test test/*.test.mjs`. To open the UI locally, run `python3 -m http.server 8000 --directory dist` and open `http://localhost:8000/`. For deployment, serve the contents of `dist/` over HTTPS. Supported browsers can install it as a web app. Offline use becomes available after the first successful asset cache.

The Rust engine is included as `dist/shopx-money.wasm`. Rebuild it with:

```sh
rustup target add wasm32-unknown-unknown
cargo test --locked --manifest-path rust-core/Cargo.toml
cargo build --locked --release --target wasm32-unknown-unknown --manifest-path rust-core/Cargo.toml
cp rust-core/target/wasm32-unknown-unknown/release/shopx_money.wasm dist/shopx-money.wasm
```

## Included workflows

| Area | What works |
| --- | --- |
| Billing | Barcode or SKU checkout, explicit customer accounts, saved quotes, unique receipts, payments, voids, returns and a verification code and phrase |
| Purchases | Supplier master, purchase orders, receiving stock, purchase bills, payables, partial payments and purchase returns |
| Accounting | Sales and purchase posting, payment and receipt vouchers, contra and journal vouchers, cash counts and period closing |
| Inventory | SKU and barcode catalogue, stock movements, reorder alerts and moving weighted-average valuation |
| Reports | Date-filtered trial balance, profit and loss, balance sheet, bill aging, day book, CSV exports |
| Bank | Review a CSV before import, skip duplicates, then match a posted non-cash payment. This is a view-only statement workflow |
| WhatsApp | Local reply commands and drafts that the operator can choose to share |
| Privacy | Separate browser-local companies, backups, access to the policy from the app, and module visibility previews |
| Devices | Responsive views with desktop and mobile navigation, glass or solid appearance, and the browser's print and install workflows |

## Scope

The public URL delivers code only. Export backups for recovery and transfer between devices. Role previews configure the interface and do not isolate users sharing one browser profile. Live banking and automated WhatsApp replies require external provider configuration. Indian statutory GST filings, e-invoicing, payroll, manufacturing and full TallyPrime parity are beyond this edition. Tax fields and printed records are for internal accounting.

The original ShopX implementation is available under **MIT OR Apache-2.0**. See `dist/MIT.txt` and `dist/Apache-2.0.txt`.
