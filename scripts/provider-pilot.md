# MarketMind provider check

Run `node scripts/provider-pilot.mjs` to inspect the plan offline. Run `node --test tests/provider-pilot.test.mjs` to check synthetic results and failures.

The live command uses a fixed fictional brief, up to three Tavily basic searches and at most one Groq request. It sends search excerpts to Groq for synthesis. It never enables the web app or imports saved briefs. The per-run ceiling is independent of the public daily limits.

Before running live, verify both accounts are free, paid overage is disabled, and enough allowance remains. The script cannot verify billing itself. Inject dedicated MM_PILOT_TAVILY_KEY and MM_PILOT_GROQ_KEY through a private environment. Set MM_PILOT_FREE_CONFIRMED=yes only after that check and run `node scripts/provider-pilot.mjs --live`. Do not commit credentials or put them in browser code.

## Review the coffee example

Compare each proposed claim with its quoted source. A café menu can establish availability. A national study of coffee consumption cannot establish cold brew demand at a Bengaluru university. Treat campus sampling as a hypothesis until audience-specific evidence supports it. Reject invented statistics, missing links and unsupported claims even if the excerpt matches.

A successful research check still leaves audience, radar, campaign, aggregate quota enforcement and provider terms to review. Keep public generation disabled. The existing public provider gate excludes this pair.

## Playground check, 31 December 2026

The three basic queries returned 15 results and 13 distinct sources. Groq Playground ran the MarketMind prompt with GPT-OSS 120B. The initial long response was incomplete. A separate compact run on the same inputs returned valid JSON with three matching quotes and no direct audience evidence. Manual review flagged unsupported product, geography and market position details. The pilot flags these specific coffee-brief concerns and missing dates for review. It does not certify factual accuracy.

This checked live provider interfaces with local processing between them. It did not validate server credentials, provider API transport, or public launch readiness. No customer data, keys or provider response dumps belong in this repository.

## Isolated backend check

The fixed brief ran through MarketMind's Node adapters with temporary keys on the free plans. Three basic searches and one synthesis returned HTTP 200. Of 13 distinct sources, one signal passed quote validation. It still required checking the product and publication date. Audience evidence was insufficient. Separate regression tests verify that compact results lacking a cited behavior stop before downstream provider calls and daily metering. The public generation gate stays closed to this combination.
