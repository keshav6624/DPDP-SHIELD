# DPDP Shield

DPDP Shield is a multi-tenant privacy operations app for small businesses. Staff can review personal-data findings, publish privacy notices, manage consent and rights requests, and document incident response. A separate customer portal lets people make consent decisions and track their own requests.

**Stack** · Next.js, React, and TypeScript · FastAPI and Python 3.12 · PostgreSQL 16 and Alembic

## Screenshots

![Staff workspace overview with open requests, scan findings, and recent activity](docs/screenshots/workspace-overview.png)

| Notice versions | Readiness evidence |
| --- | --- |
| ![Privacy notice revision history and publication states](docs/screenshots/notice-versions.png) | ![Readiness checks with evidence and confirmation states](docs/screenshots/readiness-evidence.png) |

<details>
<summary>Mobile requests queue</summary>

<img src="docs/screenshots/mobile-requests.png" width="360" alt="Mobile requests queue showing the reference, target date, and status">

</details>

## Run the demo

Install Docker with Compose v2, Make, and Python 3. Install Node.js 22 and npm on the host if you plan to run Playwright.

From the project root:

```sh
make up
make seed
```

Open [staff sign-in](http://localhost:3000/login) or the [Nilgiri Supply customer portal](http://localhost:3000/portal/nilgiri-supply). Use the `localhost` address because the demo expects that browser origin. The shared demo password is `Shield-Demo-2026!`. The demo uses synthetic data and requires no Supabase account.

| Account | Demo access |
| --- | --- |
| `owner` | Owner at Nilgiri Supply Co. and reviewer at Konkan Studio |
| `operator` | Operator at both workspaces |
| `reviewer` | Reviewer at both workspaces |
| `other-owner` | Owner at Konkan Studio |
| `customer`, `customer-two` | Separate customer accounts in the portals |
| `specialist-case` | Customer case that requires specialist review |

`make up` creates `.env` if it is missing, builds and starts the services, and applies database migrations. `make seed` leaves existing demo workspaces in place. Run `make down` to stop the stack and keep its database volume.

### Try a workflow

1. Sign in to the Nilgiri Supply workspace as `owner` and open **Scans → New scan**.
2. Save the sample below as `sample.csv` and select it. The scanner should report three rows, two columns, and two email matches in column 1.
3. Select **Save results**, reload the scan, and update the finding's disposition. Open **Audit log** to see the recorded changes.
4. In a private browser window, sign in to the customer portal as `customer`. Submit a correction request and find its reference in the staff **Requests** queue.

```csv
contact,comment
one@example.test,"quoted, text"
two@example.test,no identifier
,empty contact
```

## How it works

| Workflow | What the app does |
| --- | --- |
| CSV scanning | Parses UTF-8 CSVs in a browser worker. Detects candidate email, Indian mobile, PAN, and Aadhaar-like values. The server receives only aggregate counts when staff save the results. The limits are 5 MiB, 10,000 data rows, and 100 columns. |
| Notices and consent | Runs deterministic English-language checks on notice drafts and records staff review before publication. The portal records consent decisions per purpose, including withdrawal from a superseded notice. Withdrawals create staff follow-ups. |
| Rights requests | Supports customer and offline intake, staff assignment, identity and authority verification, case resolution, and a separate customer-visible response. |
| Incidents and evidence | Records containment and notification decisions, links evidence to readiness checks, and generates aggregate PDF reports. Report dates follow the workspace time zone, with a maximum range of 367 days. |
| Workspace access | Uses server-side role checks and PostgreSQL row-level security. The demo includes two workspaces, and customers are limited to their own portal records. |

The Next.js app sends same-origin API requests to FastAPI through a web proxy. FastAPI checks the session and workspace role, then accesses PostgreSQL through a restricted application role. The CSV worker runs separately in the browser.

| Path | Contents |
| --- | --- |
| [apps/web](apps/web) | Staff workspace, customer portal, CSV worker, and proxy |
| [apps/api](apps/api) | API, business rules, migrations, and backend tests |
| [infra](infra) | Docker Compose, database role setup, and local configuration |
| [tests/e2e](tests/e2e) | Playwright browser workflows |
| [docs/openapi.json](docs/openapi.json) | Generated API contract |

## Run the checks

[GitHub Actions](.github/workflows/checks.yml) runs the build, lint, type check, API and frontend tests, and browser journeys on pushes and pull requests.

```sh
make lint
make typecheck
make test
make e2e
```

`make test` runs the backend suite against a separate Compose PostgreSQL database and runs the frontend unit tests. `make e2e` installs the locked web dependencies and Chromium, then tests the running, seeded demo at `http://localhost:3000`. Use a disposable demo database for browser tests because they publish notices and create synthetic records. Browser screenshots and failure traces are saved under `test-results/`.

| Other command | Use |
| --- | --- |
| `make init` | Create local configuration if it is missing |
| `make migrate` | Apply pending migrations |
| `make build` | Build the container images |
| `make contracts` | Regenerate OpenAPI and TypeScript API types from the running API |

### Verified locally

| Check | Result |
| --- | --- |
| Python API tests against PostgreSQL 16 | 37 passed |
| Frontend unit tests | 14 passed |
| Chromium end-to-end tests | 7 passed |
| Ruff, ESLint, TypeScript, and Next.js build | Passed |
| Retention drill and cold restore of the synthetic database | Passed |

These checks used a native local stack. Clean-install verification through Docker Compose, a logical backup and restore, and live Supabase sign-in are still pending.

## Deployment notes

DPDP Shield is a tested local prototype. Workflow targets are internal dates. Staff manually record external follow-ups and notification decisions. Sensitive responses should be delivered through a verified channel.

<details>
<summary>Production configuration and accounts</summary>

Use an HTTPS `PUBLIC_ORIGIN`, set `APP_ENV=production` and `DEMO_MODE=false`, and configure `SUPABASE_URL` and `SUPABASE_ANON_KEY`. The FastAPI service validates Supabase tokens signed with RS256 or ES256 before creating an application session. Keep the API private behind the web proxy. Set the web server's `API_ORIGIN` if the API address differs from the Compose service address.

Keep database credentials and `FIELD_KEY` in a secret store. Use the migration role for schema changes and the restricted application role for the running API.

A successful Supabase sign-in creates an application user associated with the verified subject. A database administrator enables an approved staff account through `users.staff_enabled`. That user can create a workspace and becomes its owner. The owner can add staff by application user UUID in **Settings**. For an offline customer, the owner can verify identity and authority and link the record under **Settings → Offline customer bindings**. Verify these flows in staging with synthetic accounts before using live data.

</details>

<details>
<summary>Backup, restore, and retention</summary>

- Before a migration, take an encrypted PostgreSQL backup using `pg_dump -Fc`. Store it outside the database volume. Preserve the required database roles and the matching `FIELD_KEY` separately.
- Restore with `pg_restore --exit-on-error` into an isolated database with the required roles. Check the Alembic revision, staff and customer access, tenant isolation, decryption of a known request, and report generation.
- The initial migration blocks downgrade. For a rollback that requires the earlier schema, restore the verified pre-migration backup separately and test it with the previous compatible application release. Account for writes made since the backup before switching traffic.
- The retention command covers protected fields in closed rights requests. It skips active holds and defaults to a dry run. Run it in the API environment using a dedicated database principal with membership in `shield_retention` and a registered `maintenance:<principal>` application subject.

```sh
python -m shield.retention --workspace WORKSPACE_UUID --days APPROVED_DAYS
```

Replace the uppercase placeholders with the workspace UUID and the approved retention period. Add `--apply` after independent approval and review of the dry run. The command records applied purges in the audit log. Define retention periods, hold approval, and backup expiry before accepting live data.

</details>
