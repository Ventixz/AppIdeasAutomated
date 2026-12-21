# Pop — a 2D rigid-body physics engine, from scratch

> Part of **AppIdeasAutomated**, an automated Claude Code routine that builds one
> project a day. Source: the **Build your own Physics Engine** category of
> [build-your-own-x](https://github.com/codecrafters-io/build-your-own-x).

A small but real 2D physics engine with **no dependencies, no DOM in the core,
and no game/physics library** — just linear algebra. Rigid bodies (circles and
convex polygons) fall under gravity, collide via the Separating Axis Theorem,
and are pushed apart by sequential impulses with restitution and Coulomb
friction. The **same core** runs the browser playground, the headless CLI, the
unit suite and the Playwright end-to-end test.

## What's in the box

- **Linear algebra** — `Vec2` (add/sub/scale/dot/cross/normalize), the three
  flavours of the 2D cross product, and a `Mat2` rotation matrix used as each
  body's orientation.
- **Shapes & mass properties** — `Circle`, convex `Polygon`, and a `Box` helper.
  Mass, **centre of mass** and the **moment of inertia** are *derived from the
  geometry* and a density: a solid disk is ½·m·r²; a polygon integrates area,
  centroid and the second moment over its edges and recenters itself on its
  centroid (verified in the tests: a box comes out to the textbook
  `m(w²+h²)/12`).
- **Collision detection (narrowphase)** via the **Separating Axis Theorem**,
  producing a contact **manifold** (normal + penetration depth + up to two
  contact points) for every pairing:
  - circle ↔ circle
  - circle ↔ polygon (face / vertex Voronoi regions)
  - polygon ↔ polygon (reference/incident face selection + **Sutherland–Hodgman
    face clipping** for a two-point manifold)
  with a cheap **AABB broadphase** in front of it.
- **Collision resolution** — **sequential impulses**: a normal impulse with
  mixed restitution, a friction impulse clamped by **Coulomb's law** (static +
  dynamic), full **angular** terms at each contact point, a **resting-contact**
  restitution cut-off so a ball at rest stops jittering, and **Baumgarte
  positional correction** with slop to sink bodies out of penetration.
- **Integration** — a `World` with gravity that steps using **semi-implicit
  (symplectic) Euler**. Stepping is **deterministic**: identical inputs produce
  bit-identical state (asserted).

## Run it

```bash
# browser playground — box towers, pyramids, bouncing balls, an elastic pair,
# and a "mixed rain"; click the canvas to drop a shape
open index.html            # or: python3 -m http.server && visit /index.html

# headless simulation + a human-readable summary
node cli.js --demo
node cli.js --scene stack --steps 1500
node cli.js --scene elastic --trace        # print the first body each step
node cli.js --scene pile --json            # final world snapshot as JSON

# physical-invariant self-check across every scene
node cli.js --verify

# tests
node tests.js              # 67 unit assertions, dependency-free
node e2e.js                # 20 Playwright checks driving the canvas (skips if no Playwright)
```

## Why these tests are convincing

A physics engine has no "host oracle" to diff against (unlike the regex or JSON
projects), so the suite leans on **physical invariants** instead:

- **Geometry is exact** — circle/box mass and inertia match the closed-form
  formulae; SAT penetration and normals match hand-computed overlaps.
- **Conservation laws** — an equal-mass, head-on, restitution-1 pair conserves
  momentum and never *gains* kinetic energy; a bouncy ball rebounds far higher
  than a dead one; a frictionless slide keeps its speed while a high-friction
  one decelerates.
- **Stability** — a dropped ball settles *on the surface* (not through it, not
  floating); a box tower and a pyramid stay standing; deep initial overlaps
  relax apart instead of exploding to `NaN`.
- **Determinism** — two identical setups are stepped 400× and compared
  byte-for-byte.

## Files

| File | What it is |
| --- | --- |
| `physics-core.js` | the whole engine — maths, shapes, bodies, SAT narrowphase, impulse solver, `World` (CommonJS + `window.Physics`) |
| `cli.js` | headless front-end: scenes, `--trace`, `--json`, `--verify` |
| `tests.js` | 67 dependency-free unit assertions |
| `index.html` / `style.css` / `script.js` | the canvas playground |
| `e2e.js` | 20 Playwright checks driving the playground in a real browser |

The engine deliberately keeps to the classic (non-warm-started) sequential-
impulse formulation, so tall stacks simply ask for more solver iterations — the
`stack` scene runs 40 — rather than hiding the trade-off.
