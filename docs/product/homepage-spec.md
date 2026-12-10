# OQuery homepage content specification

This file is the index for the homepage content system. It is intentionally
not the complete copy for every section. Each content item has its own
document so that wording, audience, proof, interaction, accessibility, and
implementation acceptance criteria can be reviewed independently.

## Content ownership

The homepage is a product introduction, not a replacement for the OQuery
reference documentation. It should:

- explain the problem OQuery solves;
- show a working query before making architectural claims;
- use the live demo as proof rather than illustrative screenshots;
- link readers to the detailed documentation when they need implementation
  guidance; and
- distinguish implemented behavior from roadmap ideas.

The product definition owns the product's underlying claims. The documents
below own the homepage's audience, sequence, copy, evidence, and acceptance
criteria.

## Compact static homepage (current redesign)

The homepage is a **static, compact** introduction. It must not connect to the
database. Specifically, it must not:

- execute queries, generate SQL, or render live result tables;
- load domain, entity, relationship, or function metadata for display;
- open the connection prompt while the visitor is on `/`; or
- show database-provider or connection status panels.

The database-provider check (`fetchDbProvider`) runs once on load, including
on `/`, so the top menu knows whether a default connection exists. Playground
and Metadata are disabled in the top menu when no connection has succeeded.

Examples and the hero query are read-only code samples. Actions that need the
engine (Open Playground, Explore metadata, Read the documentation) navigate
away from the homepage, and the connection prompt is shown only after that
navigation.

The page is composed of four sections:

| Order | Section | Content |
|---:|---|---|
| 1 | Hero | Promise, benefit chips, fit / not-fit lists, static hero query sample |
| 2 | Query examples | Tabs A–G with static read-only query text |
| 3 | How it works | Metadata bridge figure and the query interfaces, as one line |
| 4 | Final conversion | Open Playground, Read the documentation |

### Visual direction

The current implementation uses a product-led sequence rather than a feature
catalog:

1. **Orient** — the hero states the distinction between a business question
   and a physical database, with a static query window as the visual anchor.
2. **Explain** — the method section shows the three-step model, ask, and
   resolve flow, followed by the same-intent translation strip.
3. **Prove** — the example tabs let visitors inspect progressively richer
   static queries without implying that the homepage has a database session.
4. **Qualify and convert** — fit guidance sets expectations before the
   Playground and documentation calls to action.

The visual system intentionally uses a dark workspace surface, restrained
teal/green status accents, compact monospace query samples, and responsive
stacking. The hero, proof strip, method cards, examples, fit guidance, and
final conversion should remain visually distinct; avoid reintroducing a dense
feature catalog or live dashboard to the homepage.

Developer model, security, and database-support content is not shown on the
homepage in this redesign. Their item documents remain the content reference
for the detailed documentation and any future homepage revision.

## Content documents

The item documents below were written for the live-demo homepage. Where they
describe live execution, live metadata, or database-provider display, the
compact static homepage above takes precedence.

| Order | Homepage item | Content document |
|---:|---|---|
| 1 | Hero and live playground | [01-hero-and-playground.md](./homepage/01-hero-and-playground.md) |
| 2 | Query examples | [02-query-examples.md](./homepage/02-query-examples.md) |
| 3 | Metadata explanation | [03-metadata-explanation.md](./homepage/03-metadata-explanation.md) |
| 4 | Query interfaces and one engine | [04-query-interfaces.md](./homepage/04-query-interfaces.md) |
| 5 | Developer model and extensibility | [05-developer-model.md](./homepage/05-developer-model.md) |
| 6 | Security and control | [06-security-and-control.md](./homepage/06-security-and-control.md) |
| 7 | Fit and use cases | [07-fit-and-use-cases.md](./homepage/07-fit-and-use-cases.md) |
| 8 | Database support | [08-database-support.md](./homepage/08-database-support.md) |
| 9 | Navigation and final conversion | [09-navigation-and-conversion.md](./homepage/09-navigation-and-conversion.md) |
| 10 | Content governance and release checks | [10-content-governance.md](./homepage/10-content-governance.md) |

## Reading and implementation order

1. Read the hero document to understand the promise and the first interaction.
2. Read the examples document to understand the evidence required to support
   the promise.
3. Read the metadata and interface documents to understand the explanation
   that follows the evidence.
4. Read the developer, security, and database documents before publishing
   technical claims.
5. Read the navigation and governance documents before changing links, labels,
   or release behavior.

## Current implementation map

The React implementation is in
[`src/OQuery.UI.Frontend/src/components/home/`](../../src/OQuery.UI.Frontend/src/components/home/).
The primary content constants are in
[`home-content.ts`](../../src/OQuery.UI.Frontend/src/components/home/home-content.ts),
and the section composition is in
[`home.tsx`](../../src/OQuery.UI.Frontend/src/components/home/home.tsx).

These documents are the content contract; they do not instruct a contributor
to rebuild the homepage in this task. A future implementation change should
update the relevant content document and the code together.

## Non-goals

- This is not a visual design file.
- This is not an API reference.
- This is not a complete OQuery syntax tutorial.
- This does not authorize claims about features that are marked roadmap,
  unavailable in the live demo, or not verified by tests.
