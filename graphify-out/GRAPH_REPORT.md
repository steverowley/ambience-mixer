# Graph Report - ambience-mixer  (2026-11-20)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 262 nodes · 307 edges · 17 communities (14 shown, 3 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 1 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `841dd17e`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- verify.js
- steps
- audit.js
- ref_fs
- layout.js
- ios.js
- subset_font.py
- preview_cards.js
- n
- stamp.js
- build.mjs
- browser.js
- smoke.js
- why_tbar.js
- on
- vercel.json

## God Nodes (most connected - your core abstractions)
1. `n` - 13 edges
2. `main()` - 5 edges
3. `steps` - 5 edges
4. `steps` - 5 edges
5. `jobs` - 5 edges
6. `steps` - 5 edges
7. `build()` - 4 edges
8. `row()` - 4 edges
9. `strokes()` - 4 edges
10. `assets` - 4 edges

## Surprising Connections (you probably didn't know these)
- None detected - all connections are within the same source files.

## Import Cycles
- None detected.

## Communities (17 total, 3 thin omitted)

### Community 0 - "verify.js"
Cohesion: 0.05
Nodes (37): A, after, app, B, back, before, body, byId (+29 more)

### Community 1 - "steps"
Cohesion: 0.11
Nodes (25): name, runs-on, steps, name, runs-on, steps, jobs, assets (+17 more)

### Community 2 - "audit.js"
Cohesion: 0.08
Nodes (22): app, body, bug(), byId, check(), fs, html, idRefs (+14 more)

### Community 3 - "ref_fs"
Cohesion: 0.10
Nodes (12): { execFileSync }, fs, html, MUTANTS, os, path, SRC, TMP (+4 more)

### Community 4 - "layout.js"
Cohesion: 0.09
Nodes (16): cardMin, cardPad, chipFont, chipPadX, fs, html, narrowItems, path (+8 more)

### Community 5 - "ios.js"
Cohesion: 0.11
Nodes (16): ANDROIDS, before, dv, fs, html, ios, mac, noWake (+8 more)

### Community 6 - "subset_font.py"
Cohesion: 0.13
Nodes (6): build(), main(), orb_layer(), radial_bg(), fetch_css(), main()

### Community 7 - "preview_cards.js"
Cohesion: 0.18
Nodes (14): dest, fs, html, nearness(), path, ROOT, row(), sdest (+6 more)

### Community 9 - "stamp.js"
Cohesion: 0.17
Nodes (9): CR, crypto, found, fs, path, ROOT, sw, swPath (+1 more)

### Community 10 - "build.mjs"
Cohesion: 0.20
Nodes (6): buf, DERIVED, OUT(), scale(), SHIPPED, SRC

### Community 11 - "browser.js"
Cohesion: 0.29
Nodes (9): connect(), findChrome(), fs, main(), ok(), os, path, sleep() (+1 more)

### Community 12 - "smoke.js"
Cohesion: 0.28
Nodes (3): makeDom(), makeNode(), seedFromMarkup()

### Community 13 - "why_tbar.js"
Cohesion: 0.29
Nodes (7): fs, hides, html, ids, layout(), path, pill()

### Community 14 - "on"
Cohesion: 0.40
Nodes (5): on, pull_request, push, workflow_dispatch, branches

## Knowledge Gaps
- **3 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `makeNode()` connect `smoke.js` to `n`?**
  _High betweenness centrality (0.074) - this node is a cross-community bridge._
- **Should `verify.js` be split into smaller, more focused modules?**
  _Cohesion score 0.04878048780487805 - nodes in this community are weakly interconnected._
- **Why does `n` connect `n` to `smoke.js`?**
  _High betweenness centrality (0.071) - this node is a cross-community bridge._
- **Should `steps` be split into smaller, more focused modules?**
  _Cohesion score 0.11076923076923077 - nodes in this community are weakly interconnected._
- **Should `audit.js` be split into smaller, more focused modules?**
  _Cohesion score 0.08333333333333333 - nodes in this community are weakly interconnected._
- **Should `ref_fs` be split into smaller, more focused modules?**
  _Cohesion score 0.10276679841897234 - nodes in this community are weakly interconnected._
- **Should `layout.js` be split into smaller, more focused modules?**
  _Cohesion score 0.09090909090909091 - nodes in this community are weakly interconnected._