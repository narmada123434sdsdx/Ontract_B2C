# Automatic contractor assignment

When an administrator selects **Auto-assign by ranking, with timed offers**, Ontract snapshots the currently eligible contractors in ranked order and offers the booking to one contractor at a time. A contractor can accept or decline in the contractor portal. A decline moves to the next candidate immediately. An unanswered offer moves on after its deadline.

The ranking uses a Bayesian adjusted customer rating, automatic-offer acceptance rate, completed jobs, and current workload, in that order. Contractors must be active, profile-approved, service-category eligible, and available for the full booked service duration. Each offer records the ranking inputs used at the start of the run.

## Configuration

Set these values in `backend/.env`:

```dotenv
AUTO_ASSIGN_RESPONSE_TIMEOUT_SECONDS=60
AUTO_ASSIGN_WORKER_POLL_SECONDS=2
```

The response timeout defaults to 60 seconds and accepts values from 15 seconds to 24 hours. The worker poll interval defaults to 2 seconds and accepts values from 1 to 60 seconds. A timeout is enforced by the database worker, so reassignment occurs within approximately one poll interval after the deadline, subject to database and process availability.

## Run locally

Apply the migrations, then run Django and Vite as usual. Start the assignment worker in its own backend terminal and leave it running:

```powershell
cd backend
.\.venv\Scripts\python.exe manage.py migrate
.\.venv\Scripts\python.exe manage.py run_auto_assignment_worker
```

For production, run the same worker command as a separately supervised service with automatic restart and process monitoring. Keep PostgreSQL available to both the web application and worker. The admin booking detail panel reports whether the worker heartbeat is current. The worker can be run in more than one process; booking row locks and the active-run constraint prevent duplicate offers.

## Admin and contractor behavior

- The admin booking details panel shows the current contractor, attempt number, response deadline, countdown, prior outcomes, and the ranking inputs for each offer. It refreshes while a run is active.
- Admins can stop an active run and return the confirmed booking to the manual assignment queue.
- If candidates are exhausted, the booking returns to `CONFIRMED`, the admin receives a portal notification, and the customer is told that a new assignment is needed.
- Cancelling a booking closes an active run and marks the outstanding offer cancelled.
- Accepting after the deadline is rejected even if the worker has not polled yet; the offer is expired and the next candidate is selected in the same locked transaction.
- Automatic assignment does not reserve contractors while they are only being considered. Availability is locked and checked again immediately before every offer.

The run and attempt history is stored in PostgreSQL. It survives application and worker restarts and remains available in the admin tracking endpoint at `/api/admin/bookings/<id>/auto-assignment/`.
