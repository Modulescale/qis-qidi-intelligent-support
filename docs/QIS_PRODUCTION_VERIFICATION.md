# QIS production AI deployment and verification

Production target: `https://qis.modulescale.com`

## Architecture

The browser calls QIS session APIs. Those server routes load the persisted/current session, perform deterministic context extraction, invoke the configured reasoning provider, retrieve the checked-in verified QIDI index, pass retrieved excerpts into the second reasoning call, validate structured output, and apply the official-procedure gate. The browser never calls an AI provider directly.

The primary public deployment is Vercel/Next.js. GPT Sites forwards its server-side reasoning requests to the verified Vercel origin through `QIS_REASONING_API_URL` so no provider credential is copied into the client bundle.

## Environment variables

| Name | Purpose | Required | Exposure | Default when absent |
| --- | --- | --- | --- | --- |
| `AI_PROVIDER` | Selects `vercel-ai-gateway` or `openai` | Recommended | Server-only | Gateway when a Gateway/OIDC token exists; otherwise direct OpenAI |
| `AI_MODEL` | Provider model identifier | Optional | Server-only | `openai/gpt-5.4-mini` for Gateway, `gpt-5.4-mini` for direct OpenAI |
| `AI_GATEWAY_API_KEY` | Long-lived Gateway credential for local/non-Vercel environments | Optional | Secret, server-only | Vercel runtime OIDC is attempted |
| `VERCEL_OIDC_TOKEN` | Short-lived Vercel Gateway credential | Automatic | Secret, server-only | At function runtime Vercel supplies it as `x-vercel-oidc-token` |
| `OPENAI_API_KEY` | Direct OpenAI fallback credential | Required only with `AI_PROVIDER=openai` | Secret, server-only | Safe `provider_unavailable` response |
| `LLM_PROVIDER` | Legacy provider-selection fallback | Optional | Server-only | `AI_PROVIDER` takes precedence |
| `QIS_REASONING_API_URL` | Server-to-server reasoning origin used by GPT Sites | Sites only | Server-only configuration | Local provider path is used |
| `DEMO_MODE` | Explicitly enables fixture/demo reasoning | Required as `false` in production | Server-only | Production agent path |

Never create a `NEXT_PUBLIC_*` AI credential. Do not place credential values in source, logs, screenshots, fixtures, or Git history.

## Vercel configuration

- Framework: Next.js
- Install: `pnpm install --frozen-lockfile`
- Build: `pnpm run build:vercel`
- Node: `>=22.13.0`
- Production API routes use the Node server runtime and same-origin browser requests.
- `www.modulescale.com` is outside this project and must not be modified.

The Vercel project has OIDC federation enabled. An authenticated Gateway request additionally requires the team AI Gateway account to be active and funded. Until activation succeeds, production must remain in the explicit `provider_unavailable` state; it must not fall back to Demo Mode.

## DNS handoff

Vercel currently reports this exact required record:

```text
Type: A
Host/Name: qis
Value: 76.76.21.21
TTL: provider default
```

Do not replace or edit the `www` record. Although the domain registrar is external, Vercel's inspection currently reports authoritative nameservers `isaac.ns.cloudflare.com` and `veronica.ns.cloudflare.com`. Therefore the record must be created wherever those authoritative DNS records are managed. If DNS authority is moved back to Gabia first, create the same Vercel-returned record in Gabia only after that nameserver change is complete.

Verify with:

```text
nslookup qis.modulescale.com
```

and then confirm HTTPS and `/robots.txt` on the production hostname.

## Safe operational logging

Each local server-agent completion emits one JSON event named `qis_agent_operation`. It contains request/session identifiers, provider/model, call count, provider/retrieval/total latency, token counts when returned, structured-output status, source and hypothesis counts, failure code, and procedure eligibility. It excludes prompts, user messages, exact errors, retrieved excerpts, credentials, and chain-of-thought.

## Production E2E procedure

Production AI verification is PASS only after all of these are observed on `qis.modulescale.com`:

1. A real authenticated provider call returns `aiSucceeded=true` and no `provider_unavailable`.
2. Structured semantic observations are present.
3. `knowledgeRetrievedBeforeReasoning=true` and relevant exact-printer QIDI sources are returned.
4. Hypotheses and a targeted evidence-gap question are generated.
5. A second answer is retained and causes re-reasoning.
6. Bed/leveling, an unseen paraphrase, extrusion, and VFA flows remain relevant and avoid unrelated fixed menus.
7. Missing provider, malformed output, and no-source cases preserve the session and never fabricate an official procedure.
8. Back, Forward, Refresh, Home, New Diagnosis, image attachment, exact error, and all three viewport scroll checks pass on the deployed domain.
9. The browser bundle contains no AI credential or credential variable value.

Record the `x-qis-request-id` response header with the safe Vercel log event when diagnosing a run. HTTP 200 without a successful provider result is not sufficient.

## Current handoff state

Source, mocked integration, failure safety, builds, and deployment architecture are verified. The real authenticated production model call remains pending until AI Gateway account activation succeeds and the DNS record resolves. Do not mark production AI verification PASS before rerunning the E2E procedure above.
