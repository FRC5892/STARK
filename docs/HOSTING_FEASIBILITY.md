# Hosting feasibility (historical)

This records the December 15, 2026 evaluation, not current prices or run-time guarantees. Prisma Compute and Prisma Postgres were chosen, with Heroku as a fallback. See [deployment operations](DEPLOYMENT.md) for the implementation and [pilot checklist](PILOT_CHECKLIST.md) for current acceptance tests.

## Why Prisma

- One provider for a portable Node-compatible Express service and PostgreSQL. Validate a Composer-built artifact rather than assuming workspace member deployment works.
- GitHub Actions can gate releases on CI and exchange an OIDC credential for deployment. Use neither a long-lived service token nor a second automatic builder.
- Composer can manage PostgreSQL migrations before service release. App rollback cannot undo a schema change.
- Managed TLS and custom hostnames support the exact origin required for OAuth and kiosk access.
- Scale-to-zero may be suitable for an online-only kiosk. Measure cold starts and stale database connections rather than using an artificial keepalive.
- At the time of review there was no native cron, and Free did not include daily managed snapshots. Independent encrypted backup, storage, scheduling and recovery required separate approval.

## Indicative costs at the time

These are historical provider limits from the original documentation review, not current quotes:

| Free tier | Monthly allowance |
| --- | ---: |
| HTTP requests | 1 million |
| Memory | 360 GB-hours |
| Active compute | 4 vCPU-hours |
| Outbound transfer | 10 GB |
| Database operations | 200,000 |
| Storage | 2 GB |

The Starter tier was listed at $10/month plus metered Compute, 5 million requests, 1 million database operations and seven-day managed backup retention. Free quota exhaustion could pause a service. Confirm current plan, spend limits and exhaustion behavior before operational use.

The original illustrative model assumed four four-hour meetings a week and a five-second presence poll, about 50,000 polls/month. If each used four counted database operations, that could reach 200,000 operations. Those assumptions were not measured and do not describe the current idle polling cadence. Check real provider metrics instead. The $10–15/month planning target was not a guarantee.

## Validation requirements

Before real student data:

- Verify ownership, region, billing, quotas and data-handling approval.
- Prove clean builds, migration replay, locking/transactions, and CI-gated main-only releases; a failed or skipped deploy is not success.
- Verify HTTPS, version/readiness checks, rollback, Google OAuth, session continuity and warm/cold behavior.
- Test independent encrypted backup and restore, then confirm hosted backup ownership, schedule and recovery objectives.

Reassess the fallback provider if packaging, database behavior, reliability or cost cannot meet requirements safely.

## Decision record

On December 15, 2026, Prisma 8 was approved for all persistence and migrations, including the release candidate. This exception to the stable-release preference depends on pinned matched packages, CI and synthetic validation. It does not authorize use with real student records.

## Sources (reviewed December 15, 2026)

- [Compute](https://www.prisma.io/docs/compute) and [Express guide](https://www.prisma.io/docs/guides/frameworks/express)
- [Deploy an existing app](https://www.prisma.io/docs/guides/compute/deploy-existing-app) and [limitations](https://www.prisma.io/docs/compute/limitations)
- [Deploy on push](https://www.prisma.io/docs/compute/deploy-on-push) and [GitHub integration](https://www.prisma.io/docs/compute/github)
- [Domains](https://www.prisma.io/docs/compute/domains), [deployments](https://www.prisma.io/docs/compute/deployments) and [FAQ](https://www.prisma.io/docs/compute/faq)
- [Postgres pooling](https://www.prisma.io/docs/postgres/database/connection-pooling) and [connecting](https://www.prisma.io/docs/postgres/database/connecting-to-your-database)
- [Pricing](https://www.prisma.io/pricing) and [Compute pricing](https://www.prisma.io/docs/compute/pricing)
