# Ontract B2C — development baseline
Source: supplied snapshot cb8c7f6 (as reported by user). Existing API URLs and migrations retained. Removed obsolete nested frontend ZIP from delivery only.

## Changes
- Fixed admin login being treated as an authenticated request by shared API client. Contractor signup no longer clears an existing authenticated session.
- Refresh requests carry expected session ID when refreshing a protected request; server rejects mismatches. Existing rotation and replay rejection retained (409, not family revocation).
- Customer service/repository entry points added; admin route delegates account, assignment and review operations via admin service. Shared account, booking, catalog and payment modules intentionally retained. Admin overview status aggregation uses SQL; remaining ORM conversion pending.
- Existing pending contractor application, inactive user and admin approval flow retained. Admin-created contractors are directly authorized by admin, as before.
- Demo payment is explicit customer acceptance; rating now precedes admin demo settlement/closure. Existing completed paid bookings can still be rated. No real payments, separate customer approval state or rework added.
- Mobile CSS improvements for all three portals. Existing Redux provider and role slices retained.

## Verification
Python AST and shared API client JavaScript syntax checked. Django dependencies unavailable in build environment; npm offline install failed (uncached Vite). No PostgreSQL runtime, browser rendering, Redux runtime, frontend build or integration tests verified. Added/updated Django regression assertions for refresh mismatch and rating-before-closure. Run on local machine before merging.

## Local validation (PowerShell)
Back up PostgreSQL and keep local .env and .venv. From backend: activate .venv, pip install -r requirements.txt, python manage.py check, python manage.py migrate --plan, python manage.py migrate, python manage.py makemigrations --check --dry-run, python manage.py test marketplace, python manage.py runserver. Tests require permission to create a separate test database. From frontend: npm ci, npm run build, npm run dev. Use same host consistently (localhost:5173), Vite proxy to Django. Inspect browser cookies and refresh after 5 minutes; verify admin login, contractor pending/denied/approved, cross-role denial, logout and Redux clearing. Test mobile widths 320, 375, 768 and desktop 1440.

## Release blockers
Real payment gateway/webhooks, explicit approval/rework, audit logs, rate limits, full raw SQL conversion, security and concurrency testing, production HTTPS/proxy configuration, responsive browser verification. Do not deploy as production-ready yet.
