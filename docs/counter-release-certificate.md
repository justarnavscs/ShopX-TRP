# Elite Output Matrix release certificate

ShopX TRP counter candidate · 12 December 2026 IST · Production / Growth

**Final status · BLOCKED for public release**

The candidate is tracked in a draft GitHub pull request. The existing public deployment stays on its previous release. This certificate applies to the counter changes and records remaining whole-product gates.

| Area | Score | Status | Evidence and remaining work |
| --- | --- | --- | --- |
| Security | 6/10 | FAIL | Camera starts on request, frames are local, and the app CSP constrains script and connection origins. The pinned ZXing npm dependency audit reported zero entries. Production response-header verification and a complete app security review remain open. Identity and API rate limits are inapplicable to this client-only workspace. |
| Reliability | 8/10 | PASS for tested counter path | Chromium verifies sale, receipt, stock and balanced postings together, last-unit contention, recovery after an interrupted acknowledgment, company-scoped drafts and deletion, and reopening the cached workspace offline. Scope covers the counter path and existing automated accounting checks. |
| Accessibility | 7/10 | UNVERIFIED across full workspace | axe-core 4.10.3 reported zero automatic WCAG A/AA findings for checkout, scanner and privacy at 360 and 1440 CSS px. Keyboard code entry, Escape and mobile basket focus were exercised. Physical assistive-technology and whole-app keyboard checks remain open. |
| Legal / privacy | 6/10 | FAIL | Privacy, terms and storage pages describe the implementation. Company export and deletion are available, and no tracking scripts load. The deployment operator's privacy contact, host processing details and qualified counsel review remain open. |
| Performance | 7/10 | UNVERIFIED on hardware | Three cold Chromium runs at 360 × 740 CSS px, 4× CPU slowdown, 150 ms latency and 1.6 Mb/s download with gzip. Median LCP 1.332 s, CLS 0 in each run, and 74,214 bytes of compressed initial modules. Scanner-open interactions measured up to 64 ms. Field INP remains unmeasured. Local Lighthouse reported 99 performance, 100 accessibility, 100 best practices and 100 basic SEO. |
| SEO | — | UNVERIFIED | Title, description and favicon exist. The search landing-page rollout, canonical and social metadata, sitemap, and Search Console verification remain open. |
| Design / content | 8/10 | PASS for tested counter path | One evergreen material, solid touch surfaces, reduced-motion branch, 44 px scanner controls, action-based empty states, real catalogue categories and optional local product thumbnails. The visual source used for behavior only is the attached clip from 0 to 15 seconds. |
| Mobile | — | UNVERIFIED on hardware | Chromium emulation at 320, 360 and 390 px checked fallback, overflow and checkout behavior. Real Android and iPhone camera, keyboard and landscape tests remain open. Physical 58/80 mm printer output remains open. |
| Tests | 8/10 | PASS locally | 16 Node tests, 4 Rust tests, and four Chromium browser scenarios. GitHub CI runs the same fixture-based workflows on the candidate. |

The weighted score remains unassigned because critical areas and hardware lack evidence. Cookie consent for analytics is inapplicable because no tracking scripts load. Google is loaded only on explicit connection for optional encrypted backup. Local deletion affects the selected company and leaves separately exported copies under the operator's control.

Recorded exceptions and decisions are in the [build brief](counter-build-brief.md). The existing Sale transaction stays authoritative, added glass effects are limited to controls, and a ZXing decoder is loaded on request for cross-browser support. The 15-second clip shows a printer but provides no pairing or print-job evidence. Direct Bluetooth pairing is outside this candidate.

Before public promotion, exercise checkout and printing on physical Android and iPhone hardware, complete privacy and deployment-operator review, and run the remaining production security, accessibility, search and performance checks. Confirm production headers, domain and operational alert ownership before signing a SHIP certificate.
