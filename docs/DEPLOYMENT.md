# STARK deployment — synthetic foundation only

Status: deployment configuration under validation; no hosted release, real roster, production OAuth or custom DNS is authorized yet. The single hosted environment is named production by Prisma, but must contain synthetic data only until the documented production gates are approved.

## Design

- One Prisma Compute service (`majestic-lime-chipmunk.web`) and one Prisma Postgres database, defined in `module.mjs`. Composer applies the reviewed on-disk migration chain to the emitted contract before releasing the dependent service. Do not use schema push or run migrations in request handling.
- One portable Express server, with thin entry points for Node/Docker and Compute. The regular Node app continues to read DATABASE_URL; Compute obtains its bound database URL and port from the service declaration. Both use the same Prisma 8 runtime and pool settings. Build packages static frontend assets into the server output rather than relying on files outside that artifact.
- Composer tooling is pinned to 0.43.0 alongside the existing Prisma 8 RC CLI/runtime. Compute runs deployed Node-compatible code using Bun; CI tests the Node version and Composer packaging, but actual hosted runtime must be validated.
- The CI workflow deploy job requires all verification steps to succeed, only runs on main (push or manually dispatched from main), and is disabled unless STARK_DEPLOY_ENABLED is true. A serialized deploy refuses an outdated main revision. No preview deployment jobs are defined. The GitHub integration may still represent Git branch metadata.
- OIDC grants a short-lived workspace credential to the official deploy action; do not add a persistent service token. The action is pinned to a reviewed commit and its outcome must actually be succeeded, not skipped-no-credential. The release check validates provider HTTPS, reports the exact Git SHA, checks the database readiness endpoint and fetches all three frontend JS bundles. The action URL is never used as shell code.

## One-time owner setup after the configuration PR merges

1. In [Prisma Console](https://console.prisma.io/), use a team-owned workspace and confirm Free plan, region, quota and ownership. Connect/import FRC5892/STARK into the project named **stark** with **GitHub Actions** as the builder, not Prisma Builds. Do not create an independent database: the Composer module manages the database. If the app is already connected, check its builder and project name first; do not delete resources without review.
2. Approve the Prisma GitHub App for only this repository if the organization requires approval. The Console may offer or generate a setup PR. Do not merge that generic workflow: it deploys feature branches and bypasses STARK's CI gate. The reviewed `.github/workflows/ci.yml` already contains the deploy action. If the Console generated a competing PR, leave it unmerged/close it.
3. In GitHub repository **Settings → Secrets and variables → Actions → Variables**, add PRISMA_REGION with the approved region (e.g. `us-east-1` for US East). Confirm no paid plan, domain change or existing-data migration is involved.
4. Add repository variable STARK_DEPLOY_ENABLED = `true` only after steps 1–3 and review. In **Actions → CI → Run workflow**, select main. This runs the same complete verification job before releasing. Future main merges trigger it automatically. No long-lived token or DATABASE_URL is required in GitHub.
5. Inspect the deployment job. If credentials are missing, the action may skip but STARK's verification step deliberately fails the job. The job must report a healthy current commit and three functioning frontend bundles. Confirm the URL and resource names in Prisma Console. No student roster or real IDs.

## Release operation and rollback

- Review migrations and backward compatibility before merge. Keep the GitHub Actions main CI job required in branch protection; do not manually deploy from other branches.
- In the Actions log confirm the commit, exact provider URL and health results. In Console verify database and service versions, usage, region and startup logs. Test cold wake/reconnect, service restart, sessions/auth later, cost accounting, and backup restoration with synthetic data.
- Disable automatic release by removing or setting STARK_DEPLOY_ENABLED to false. This prevents future jobs; an already running deploy must be reviewed separately. It does not shut down the live service.
- If deployment fails, inspect Console logs, then fix forward via a reviewed PR. Roll back a service version from Console only if the earlier application is compatible with the current schema; service rollback does not restore data or undo migrations. Do not destroy or reset the database to repair a release.
- Before enrolling real students: obtain school/team approval, implement auth and authorization, verify migration and backup/restore, exercise kiosk hardware, approve retention, operational/cost limits, and configure domain/TLS and OAuth. No automatic DNS change.

## Source references

- https://www.prisma.io/docs/guides/compute/deploy-existing-app
- https://www.prisma.io/docs/compute/deploy-on-push
- https://www.prisma.io/docs/compute/github
- https://github.com/prisma/cloud-deploy-action/tree/85c7a2ff6a37729b1cbd24adb2f132037b70349a
