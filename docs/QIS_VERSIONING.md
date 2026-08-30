# QIS version branches and rollback policy

QIS keeps every production milestone as an immutable Git branch. Version branches are rollback points: after publication they must never be force-pushed, rebased, or reused for unrelated work.

## Historical release map

| Branch | Commit | Milestone |
| --- | --- | --- |
| `v1`, `v1.0` | `837c2ba` | Initial QIS diagnostic support experience |
| `v1.1` | `20398df` | V1.1 diagnostic routing and branding |
| `v1.2.0` | `acc2530` | Phase 3 history and Wiki knowledge connection |
| `v1.2`, `v1.2.1` | `189eaec` | Phase 3 plus public Vercel deployment target |
| `v1.3.0` | `e1bea45` | Phase 4B real QIDI Wiki interactions |
| `v1.3.1` | `389d50f` | Attachment preview stabilization |
| `v1.3`, `v1.3.2` | `b71189c` | Phase 4B viewport and session-context hotfixes |
| `v1.4` | `d0ca82b` | Phase 4C–4D server-side reasoning agent |
| `v1.4.1` | Version-policy commit | Version branch and rollback policy |

## Required workflow for every update

1. Fetch and inspect the latest `main` before changing code.
2. Create a working branch named `develop/vX.Y.Z-short-topic` from the inspected `main`.
3. Implement and validate on the working branch. Run typecheck, lint, diagnostic tests, crawler tests, both deployment builds, and relevant browser flows.
4. Merge the validated work into `main` without rewriting published history.
5. Create an immutable branch named `vX.Y.Z` at the exact validated merge commit and push both `main` and the version branch to GitHub.
6. Deploy the exact same commit to Vercel and GPT Sites, then record the commit and URLs in the completion report.
7. Never delete or force-update a published `vX.Y.Z` branch. Corrections receive a new patch version.

## Rollback

To investigate or redeploy an older version, create a temporary branch from the chosen version branch. Do not modify the version branch itself.

```text
rollback/vX.Y.Z-investigation  <-  vX.Y.Z
```

After verification, deploy the selected version commit through the normal deployment pipeline. If the rollback needs a permanent code correction, create a new patch version rather than moving the old release branch.
