# Ontract B2C — Phase 1 MVP
An original, standalone home-service booking demo using React, JavaScript (JSX), Django REST Framework and PostgreSQL. It does not modify the existing Ontract B2B project, use any external service provider database, or include proprietary Urban Company assets.

## Run on Windows (PowerShell)
Extract the ZIP into a new directory. Open the extracted Ontract-B2C-MVP folder in VS Code. Python 3.12 and Node.js 22+ recommended. Ensure ports 8000 and 5173 are free.

### PostgreSQL setup (one time)
Use a running local PostgreSQL server (version 14 or newer; 16 or 17 recommended). In pgAdmin, connect to the existing server as the PostgreSQL administrator, open Query Tool on the `postgres` database, and run these two statements separately (with autocommit enabled). Replace the example password with a strong password of your own.

```sql
CREATE ROLE ontract_b2c LOGIN PASSWORD 'replace-with-your-own-password';
CREATE DATABASE ontract_b2c OWNER ontract_b2c;
```

Do not recreate a role or database that is already present. In PowerShell, from the project root:

```powershell
Copy-Item backend/.env.example backend/.env
```

Open `backend/.env` and set DB_PASSWORD to your actual chosen role password. If using an existing PostgreSQL instance, set DB_HOST, DB_PORT, DB_NAME and DB_USER to its authorized connection details. Use a separate B2C database rather than the existing B2B database. No SQLite fallback is configured. Never commit the .env file.

### Terminal 1 — backend
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe manage.py migrate
.\.venv\Scripts\python.exe manage.py seed_demo
.\.venv\Scripts\python.exe manage.py createsuperuser
.\.venv\Scripts\python.exe manage.py runserver
```
Create your own admin username/password when prompted. If you already created an admin, skip createsuperuser. PostgreSQL must be running before migrations. The seed command creates demo categories and services in the PostgreSQL database.

### Terminal 2 — frontend
From the extracted project root:
```powershell
cd frontend
npm install
npm run dev
```
If PowerShell blocks npm.ps1, use npm.cmd install and npm.cmd run dev.

- Customer website: http://localhost:5173/
- Custom admin portal: http://localhost:5173/admin/login
- Contractor portal: http://localhost:5173/contractor/login
- Internal Django admin: http://localhost:8000/admin/
- Service API: http://localhost:8000/api/services/

All signed-in portals use authenticated WebSockets at `/ws/customer/`, `/ws/admin/`, and `/ws/contractor/`. Successful API writes and marketplace model changes publish a small invalidation event; each portal silently reloads the data for its active screen through its existing permission-checked API. The local Daphne runserver serves sockets through Vite's `/ws` proxy. Production must run the ASGI application (for example, `daphne -b 0.0.0.0 -p 8000 config.asgi:application`) behind a proxy that forwards WebSocket upgrades, and must set `REDIS_URL` to a private Redis service. Set `REDIS_URL` locally too when running the separate automatic-assignment worker; without Redis, Django uses an in-memory channel layer that only works within one process.

## CEO demo (five minutes)
1. Open the customer website and search for a service or choose a category.
2. Choose Book now; register using a new demo email and a strong password.
3. Pick a future date, an hourly slot between 9 AM and 6 PM, a sample address and 10-digit demo mobile.
4. Submit; a booking reference and PENDING status appear in My bookings.
5. Open the custom admin portal in an incognito window, sign in with your existing Django admin username/password, choose Bookings, and confirm the booking by changing status to CONFIRMED. (Customer and admin share one JWT session in the same browser profile.)
6. In Admin → Contractors, create a contractor with a category matching the booked service. In Bookings, select the contractor after confirmation. Open the contractor portal in a third browser profile; sign in with the new email and password, accept the assignment and mark completed.
7. Return to customer site and click My bookings again; the updated status is retrieved.
8. Show a second pending booking and cancellation if time permits.

## API & data
Category -> Service -> Booking (linked to Django user). The booking API sets the price from the catalog, derives the customer from the authenticated session, and validates date, slot and mobile. The marketplace API authenticates with JWT cookies and validates CSRF tokens on writes.

| Route | Methods | Purpose |
|---|---|---|
| /api/session/ | GET | Current user and CSRF cookie |
| /api/register/ | POST | Customer signup |
| /api/login/ | POST | Sign in |
| /api/refresh/ | POST | Refresh expired access |
| /api/logout/ | POST | Sign out |
| /api/categories/ | GET | Categories |
| /api/services/ | GET | Service catalog |
| /api/bookings/ | GET, POST | Own bookings / create booking |
| /api/bookings/<id>/cancel/ | POST | Cancel own pending booking |

## Backend layout

```text
backend/
├── manage.py                     Django command entry point
├── config/                       Project settings, root URLs, and WSGI
└── marketplace/                  Home-service booking app
    ├── apps.py                   App startup configuration
    ├── admin.py                  Built-in Django admin registrations
    ├── signals.py                Syncs profiles when a Django user is saved
    ├── models/                   Database models for accounts, catalog, bookings, and payments
    ├── serializers/              API input validation and response formatting
    ├── routes/                   HTTP endpoints for customers, admins, contractors, and payments
    ├── services/                 Business rules and workflows
    ├── repositories/             Database queries and writes
    ├── tests/                    API workflow tests
    ├── management/commands/      Custom commands such as seed_demo
    └── migrations/               Versioned database schema and data changes
```

`manage.py` sits beside `config/` and `marketplace/` because it runs commands for the whole project. From `backend/`, use it to run `runserver`, `test`, `migrate`, and `seed_demo`. Django finds `seed_demo` under `marketplace/management/commands/`. Keep existing migration files in version control so both new and existing databases can follow the same history.

An API change usually starts in `routes/`. Use `serializers/` for request and response fields, `services/` for business rules, and `repositories/` for database access. `admin.py` configures the built-in Django admin at `/admin/`. The custom React admin portal uses the API endpoints in `routes/admin_routes.py`.

## Checks
Backend: `python manage.py check`, `python manage.py test`. Django tests create a separate test database; use a dedicated local testing role with CREATEDB permission (do not grant this to a production app role).
Frontend: `npm run build`.

## Scope / next phase
This is a local demonstration, not production-ready. Demo prices and services are illustrative. Automatic sequential contractor assignment is now available through the separately supervised worker described in AUTOMATIC_ASSIGNMENT.md. Full capacity management, invoices, geo search, and production deployment remain next-phase work. Add these with business requirements, role policies, production settings, tests and security review before launch. The custom React admin displays database-backed metrics, booking status updates, customer records, and service/category management. The native Django admin remains available for internal management. Staff accounts are trusted marketplace operators in this MVP; granular staff permissions are a next-phase requirement.

## Contractor workflow
Run `python manage.py migrate` to apply the contractor application migration. Contractors can submit an application from `/contractor/signup`; their account remains inactive until an administrator approves it in the Applications section. Denied applications are retained, remain inactive, and cannot reapply with the same email. Approved contractors can sign in and only see their own assigned jobs. They can accept, reject (returns booking to CONFIRMED), or complete accepted jobs. Customer booking status reflects these changes on refresh. Admins can also create contractor accounts directly. Use separate browser profiles for simultaneous role demos because all portals share the JWT cookies.

## Separate role tables (migration 0003)
Run `python manage.py migrate` before starting the server. The migration backfills existing users into `marketplace_admin` and `marketplace_customer` and preserves booking/customer IDs, contractor records, and existing credentials. `marketplace_contractor` already exists. `auth_user` remains the shared Django authentication identity table; password hashes are stored there only, never copied to profile tables. Customer registrations create customer profiles, and Django staff/superuser creation creates admin profiles. Bookings now reference `marketplace_customer.user_id`. Existing booking owners retain a customer profile for history even if their role changed; portal access still enforces the current role.

## Pricing, commissions and demo settlement (migration 0004)
Use Admin → Services → Add service. Enter description, specifications, standard customer price, platform commission percentage (0–100), duration, and check Published to expose it to customers. New services default to unpublished in the custom form. Existing services retain their published status. Existing commission values default to 0%; set the commission before taking new bookings. The booking stores the agreed price, specifications, commission and provider amount. For historical bookings no commission is invented: their existing price is preserved and provider amount defaults to the full price; previously completed bookings remain closed without fabricated payments.

Demo steps:
1. Create a published service, price ₹1000 and commission 20%.
2. Customer registers and books; admin confirms and assigns a matching provider (manual or basic category matching from the assignment dropdown).
3. Provider accepts and completes the job; booking becomes SERVICE_COMPLETED.
4. Customer opens My bookings and clicks Pay (demo). The server records the booking amount, not a client-supplied amount. Status becomes PAID.
5. Admin → Finance → Demo settle. ₹200 commission and ₹800 provider earnings are recorded; booking becomes COMPLETED.
6. Customer can rate the closed booking; provider sees recorded settlement.

Payment/settlement are local database simulations only, NOT real gateway transactions, bank transfers, or invoices. Set DEMO_PAYMENTS_ENABLED=false in backend/.env to disable them. Basic auto matching excludes contractors with another assigned/in-progress booking at the same start time; full travel, service-duration overlaps, capacity/schedule, taxes, refunds, KYC, payout verification and production security remain out of scope. Use the custom admin portal for operational status changes.

### Razorpay test checkout and contractor payout simulation

With `RAZORPAY_ENABLED=true` and `PAYMENT_MODE=test`, customer checkout records a Razorpay test payment. In Admin → Finance, an administrator can choose **Simulate payout** for an eligible customer-paid job. This records the contractor amount, platform commission, admin who cleared it, and a generated `TEST-PAYOUT-*` reference, then closes the booking. It does not transfer money. Contractors can see customer-paid earnings, pending payout totals, cleared totals, and each test payout reference in their portal. This simulation is available only while `PAYMENT_MODE=test`; production payouts require a separately enabled and configured payout integration.


## JWT sessions and deployment

Run `python manage.py migrate` to apply migration 0005. Existing accounts and passwords work unchanged. Users with an existing marketplace login sign in again after rollout. Django's built-in admin uses its own session.

The customer, admin, and contractor portals share one browser session. The access JWT lasts up to five minutes. Refresh rotates the refresh JWT and the session expires seven days after login. Logout deletes the server-side session. Disabling an account or changing its password makes its tokens unusable. The browser manages the HttpOnly cookies and Redux holds the current user and portal data in memory.

Serve the frontend and `/api/` on the same HTTPS origin. Set `DJANGO_DEBUG=false`, configure `DJANGO_ALLOWED_HOSTS`, and provide independent high-entropy values for `DJANGO_SECRET_KEY` and `JWT_SIGNING_KEY`. Set `DJANGO_CSRF_TRUSTED_ORIGINS` if your deployment requires an explicit trusted origin. Set `DJANGO_TRUST_PROXY_HTTPS=true` only behind a trusted proxy that overwrites `X-Forwarded-Proto`. Production cookies are Secure and public admin signup is disabled. Provision the initial administrator with `python manage.py createsuperuser`; signed-in administrators can create additional admins from the Admins section of the portal.

Configure the reverse proxy to bypass caching on `/api/` and rate-limit login, registration, and refresh. Periodically delete expired rows from `marketplace_jwtsession` where `expires_at < CURRENT_TIMESTAMP`.

## Login verification and cleanup

The three portals share login response handling in marketplace/routes/request_helpers.py.
Request validation lives in request_serializers.py. The OTP workflow lives in
services/otp_service.py, with code generation, hashing and masking in utils/otp.py.
Mail delivery uses services/email_service.py and the Django backend in email_backend.py.

Run **python manage.py migrate** from backend before serving traffic. The
otp_codes_t table holds one current challenge per user and portal, with the
recipient email and a keyed hash. A resend replaces the old code. Delivery
failures keep retry metadata with an empty hash. For local testing only, set
`DJANGO_DEBUG=true` and `STORE_DEBUG_OTP=true` in `backend/.env`. After successful
mail submission, copy `otp_codes_t.otp_code` into the verification screen.
Anyone with database read access can use these codes until they expire.

Verification deletes a successful challenge or one that reaches the attempt limit.
Expired codes are rejected immediately. Schedule **python manage.py purge_expired_otps**
once a minute in each deployment to remove unattended expired rows. Use the
application environment and database. One scheduler per database is sufficient.
The local Windows task OntractB2C-PurgeExpiredOTPs runs while the user is signed in.
For an always-on deployment, use a server scheduler independent of interactive logins.

## Automatic contractor assignment

Automatic assignment offers each eligible contractor a timed, individually tracked opportunity, then advances through the ranked queue if they decline or do not respond. Configure its response window and run the persistent worker as a supervised process. See [AUTOMATIC_ASSIGNMENT.md](AUTOMATIC_ASSIGNMENT.md) for setup and operations.
