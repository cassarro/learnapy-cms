# Environment configuration

Each runtime validates its environment at start-up with Zod and refuses to boot when it is invalid
(`packages/server-core/src/env.ts`, `services/content-api/src/config.ts`, `apps/admin-web/src/config-schema.ts`).

| Environment | `APP_ENV` | Firebase project | Status |
| --- | --- | --- | --- |
| Local | `local` | `demo-learnapy-cms` (emulators) | Working |
| Automated tests | `test` | `demo-learnapy-cms` (emulators) | Working |
| Development | `dev` | `learnapy-cms-dev` (proposed) | **Not provisioned** |
| Staging | `staging` | `learnapy-cms-staging` (proposed) | **Not provisioned** |
| Production | `prod` | `learnapy-cms-prod` or shared Learnapy project + named DB (decision pending) | **Not provisioned** |

Templates (no secrets — every value here is either public or an identifier):

- `content-api.env.example` — Cloud Run env vars for the API.
- `content-worker.env.example` — Cloud Run env vars for the worker.
- `apps/admin-web/.env.example` — public browser config (copy to `.env.<mode>` and run `npm run build:<mode> -w @learnapy/admin-web`).

Rules enforced by validation:

- `local`/`test` require a `demo-` project and emulator hosts, so they can never touch real resources.
- `staging`/`prod` reject emulator hosts and `demo-` projects; the API requires `REQUIRE_EMAIL_VERIFIED=true`.
- The web config schema is strict: unknown `VITE_*` keys fail the build, which stops secrets being added to the bundle.

Secrets (none are needed in Phase 1) must be stored in Secret Manager and mounted into Cloud Run as env vars.
The services authenticate to Firebase/GCP with their Cloud Run service account (Application Default Credentials);
no service-account key files are used anywhere.
