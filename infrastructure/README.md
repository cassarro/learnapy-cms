# Infrastructure

> **Nothing in this folder has been deployed or provisioned.** Phase 1 runs entirely on the Firebase Emulator Suite.
> Creating projects, enabling billing or deploying requires explicit approval.

## Contents

| Path | Purpose |
| --- | --- |
| `firebase/firestore.rules` | Deny-by-default Firestore rules (clients have no direct access). |
| `firebase/storage.rules` | Deny-by-default Storage rules. |
| `firebase/firestore.indexes.json` | Composite indexes for API queries. |
| `environments/` | Per-environment configuration templates and validation rules. |
| `../firebase.json` | Emulator ports, Hosting config (security headers, `/api/**` → Cloud Run rewrite). |
| `../services/*/Dockerfile` | Cloud Run images (built from the repo root). |

## Target topology (per environment)

- **Firebase Hosting** serves `apps/admin-web/dist` at `cms.learnapy.com` with strict security headers and rewrites `/api/**` to the `content-api` Cloud Run service (same origin, no CORS in production).
- **Cloud Run `content-api`**: public ingress via Hosting; dedicated service account with `roles/datastore.user` on the CMS database only; min instances 0 (staging) / 1 (prod).
- **Cloud Run `content-worker`**: ingress `internal`, `--no-allow-unauthenticated`; invoked only by Cloud Tasks with an OIDC token (Phase 6).
- **Firestore**: Native mode, named database `learnapy-cms` (or a dedicated project). Learning App service accounts get no access.
- **Cloud Storage**: `learnapy-cms-media-<env>` and `learnapy-cms-published-<env>` buckets (Phase 3/5), uniform bucket-level access, no public ACLs.

## Deployment outline (for later approval — not executed)

```bash
# One-time, per environment (requires approval and billing):
gcloud projects create learnapy-cms-staging
gcloud firestore databases create --database=learnapy-cms --location=eur3 --project=learnapy-cms-staging
gcloud iam service-accounts create content-api --project=learnapy-cms-staging

# Per release (CI via Workload Identity Federation, never JSON keys):
docker build -f services/content-api/Dockerfile -t europe-west1-docker.pkg.dev/learnapy-cms-staging/cms/content-api:$GIT_SHA .
gcloud run deploy content-api --image=... --region=europe-west1 --service-account=content-api@... \
  --env-vars-file=infrastructure/environments/content-api.staging.yaml --no-allow-unauthenticated
firebase deploy --only hosting,firestore:rules,firestore:indexes,storage --project learnapy-cms-staging
```

Note: with `--no-allow-unauthenticated` the Hosting rewrite needs the Hosting service agent to be granted
`roles/run.invoker`, or the API runs with `--allow-unauthenticated` and relies on its own token verification
(the API rejects every unauthenticated `/v1` request regardless). Decide during provisioning.
