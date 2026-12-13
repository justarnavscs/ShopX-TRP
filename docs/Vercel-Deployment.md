# Deploy ShopX TRP Solo on Vercel

This repository contains the account-free Solo app. Import the existing
`justarnavscs/ShopX-TRP` repository into a **separate** Vercel project and
choose `main` as the production branch. The checked-in `vercel.json` serves
only `dist/`, verifies the offline fingerprint before deployment, and keeps
the service worker and application manifest eligible for revalidation.
Solo needs no API key, cloud database, or ChatGPT sign-in to open, add stock,
or issue a receipt. Google Drive is optional and needs its own web OAuth
client configuration for the exact HTTPS origin.

1. In [Vercel → New Project](https://vercel.com/new), select the intended team
   and **Import** `justarnavscs/ShopX-TRP`. Keep the repository root and the
   settings supplied by `vercel.json`. Use a hosting plan that permits your
   intended use; Vercel Hobby is for personal, non-commercial use.
2. Deploy. Open the production URL in a fresh browser profile without a
   Vercel or ChatGPT login. Confirm that the page, app script, and manifest
   load, then wait for **Ready offline** in the footer. With sample data,
   add one item, issue a receipt, go offline, and reload. Also check the
   browser on the phones and printers you plan to use.
3. Do not delete or replace the original site or attach a custom domain
   until the new address is verified. Keep the [GitHub releases](https://github.com/justarnavscs/ShopX-TRP/releases)
   as a separate downloadable fallback.

## Move existing books before switching addresses

The website files and your company data are separate. IndexedDB is scoped
to the original address and browser profile. From your working original
ShopX tab, choose **Settings → Encrypted backup**. Keep the file and its
passphrase separately in places you control. At the new address, choose
**Settings → Import as a new company**, unlock the file and review it. Check
a recent receipt, stock quantities, and reports before billing. Use only one
copy for new transactions; the two addresses do not sync.

ShopX TRP Team is a different edition. It needs its own running HTTPS host
with durable SQLite storage and is not deployed by this static Vercel
project. See the [Team Setup guide](https://github.com/justarnavscs/ShopX-TRP-Team/blob/main/docs/Team-Setup.md).
