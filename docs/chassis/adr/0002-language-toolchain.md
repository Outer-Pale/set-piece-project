# ADR 0002 · Language toolchain

## Status

- **Status:** Proposed, 18 Nov 2026. Accepted in drafting on 17 Nov 2026, then reopened on 18 Nov, when Harry ruled that the whole chassis design is work in progress and nothing stands yet. 2.5 revised for the Setpiece monorepo (ADR 0003).
- **Amended:** 18 Nov 2026, wording only, to match rulings already made: Package names are `@outer-pale/chassis-*` (they were `@augur-chassis/*`), per ADR 0019 19.1; "proposed" wording replaced, because the record is Accepted. No decision changed.
- **Batch:** 1 (ground)
- **Reversal cost:** Low for build and lint choices. High for the language rules, because syntax bans become a habit across every service an agent writes.

## Context

The runtime is Node 26 (Harry's constraint). Several questions are still open:

- Do services run TypeScript directly or compile it?
- What do chassis packages ship?
- Which package manager and monorepo tooling should we use?
- What lint and format tooling should we use?
- Which TypeScript syntax is allowed?

### Facts that bound the choice

- **Node 26 is in Active LTS.** It was released on 2026-05-05 and became Active LTS on 2026-10-28. Maintenance starts on 2027-10-20 and end of life is 2029-04-30. It is the last release on the old odd/even model, and Node 27 onwards ships one major a year ([nodejs/release](https://github.com/nodejs/release#release-schedule); [Node.js blog](https://nodejs.org/en/blog/announcements/evolving-the-nodejs-release-schedule)).
- **Type stripping is stable.** It is "Stability: 2 - Stable", and the docs list v25.2.0 as the release where it became stable. It runs by default ([Node 26 TypeScript docs](https://nodejs.org/download/release/v26.9.0/docs/api/typescript.html)). The same page sets these rules:
  - "no type checking is performed"
  - "Node.js ignores `tsconfig.json`", so `paths` aliases error. Use `#` subpath imports instead.
  - "file extensions are mandatory" (`import './x.ts'`), and type-only imports need `import type`
  - Enums, namespaces with runtime code, parameter properties, import aliases and decorators all fail. `--experimental-transform-types` was "removed" in v26.0.0.
  - "Node.js refuses to handle TypeScript files inside folders under a `node_modules` path"
- **Reference code:** augur already ran `node --experimental-strip-types` in development and `tsc` output in production, and pinned Node in six places that drifted apart.

### Decision drivers

1. One source of truth for the Node version
2. The shortest edit-run loop for agents
3. What runs in production is what was tested
4. Published packages work for any consumer
5. Lint rules can enforce architecture (fitness functions, ADR 18)
6. As few tools as possible

## Decision

### Decisions and options

#### 2.1 How services run TypeScript

| Option | Benefits | Drawbacks |
|---|---|---|
| **A. Type stripping: run `.ts` directly, check with `tsc --noEmit`** | No build step, no `dist`, no source maps needed (line numbers match). The image contains the source. Node's own recommended path | Erasable syntax only. No `paths` aliases. Type errors are caught only by CI or the editor, never at run time |
| B. `tsc` emits to `dist` | Any TypeScript syntax. A familiar workflow | A build step, a `dist` that can drift from the source, source maps. What developers run in dev differs from production (augur's split) |
| C. A bundler (esbuild, tsdown) | One file, fast start | Bundling breaks OTel's `--import` instrumentation hooks unless packages are left external. Stack traces are harder to read |
| D. `tsx` | Full TypeScript syntax at run time | A third-party loader in production, and more drift from Node itself |

**Decided: A for services.** The ban on non-erasable syntax is the cost, and it's small: union types instead of enums, explicit fields instead of parameter properties. It also rules out decorator frameworks (NestJS, TypeORM), which the HTTP ADR has to respect.

#### 2.2 What chassis packages ship

Node won't strip types under `node_modules`, so **published packages MUST ship JavaScript plus `.d.ts` files.**

| Option | Benefits | Drawbacks |
|---|---|---|
| **A. `tsc` with `rewriteRelativeImportExtensions`** | One compiler for checking and emitting. Declarations come from the same pass | Slower than a bundler, but irrelevant at chassis size |
| B. tsdown or tsup | Fast, and can emit both ESM and CJS | Another tool, and CJS isn't needed |

**Decided: A.** Packages are ESM only. Gate them with publint and `@arethetypeswrong/cli`, and with API Extractor reports so the public surface can't change by accident. All three are kept from augur.

#### 2.3 TypeScript settings

These are shared through one published `@outer-pale/chassis-tsconfig` package. The flags are Node's recommendation, plus strict settings:

```jsonc
{
  "compilerOptions": {
    "target": "esnext", "module": "nodenext",
    "erasableSyntaxOnly": true, "verbatimModuleSyntax": true,
    "rewriteRelativeImportExtensions": true,   // permits `./x.ts` imports and rewrites them on emit
    "strict": true, "noUncheckedIndexedAccess": true, "exactOptionalPropertyTypes": true,
    "isolatedDeclarations": true,   // chassis packages only: fast, explicit public types
    "noEmit": true                  // services; packages override to emit
  }
}
```

`erasableSyntaxOnly` makes `tsc` refuse the syntax Node can't run, so the editor and CI catch it before run time.

#### 2.4 Package manager

| Option | Benefits | Drawbacks |
|---|---|---|
| **A. pnpm 12** (amended 17 Nov 2026; ADR 19) | Strict `node_modules` (no phantom dependencies). Catalogs give one version range per dependency. `strictDepBuilds` with an `allowBuilds` list blocks install scripts by default (pnpm 11 replaced `onlyBuiltDependencies`). `pnpm deploy --prod` for images. Proven in augur | Not bundled with Node, so pin it through `packageManager` and Corepack, or install it directly |
| B. npm | Ships with Node | Flat `node_modules` allows phantom dependencies. Weaker workspace and catalog support |
| C. Bun | Fast installs | A second runtime's tooling next to Node, which adds ecosystem risk |

**Decided: A.**

#### 2.5 Workspace tooling

There are three repo shapes (ADR 0003):

| Repo | Shape | Tooling |
|---|---|---|
| `augur-chassis` | Several packages plus the template | pnpm workspaces with `pnpm -r`, as augur-kit does |
| **Setpiece** (platform) | Several services plus their contract packages, each deployable alone | pnpm workspaces plus **Turbo**, for affected-only tasks (`turbo run test --affected`) and caching. Without it, every PR rebuilds and tests every service |
| Application repos | One service, or a few parts | Plain pnpm |

**Turbo or Nx for Setpiece:** Turbo is a task runner only. It is proven in augur and adds no code generators or plugins. Nx adds generators and a project graph, which overlaps with Copier (ADR 0004) and dependency-cruiser (ADR 18). **Decided: Turbo.**

#### 2.6 Lint and format

| Option | Benefits | Drawbacks |
|---|---|---|
| **A. ESLint 10 (flat config) with typescript-eslint 8, plus Prettier** (amended: ESLint 9 has been end of life since 6 Aug 2026. TypeScript is pinned `<6.1` until typescript-eslint supports TypeScript 7) | Type-aware rules and a mature API for custom rules, which ADR 18 needs (for example "no `fetch` without a deadline" and "no `process.env` reads outside config"). Proven in augur | Slower. Two tools |
| B. Biome | One fast tool for both | Its plugin model is younger and can't yet express type-aware fitness rules |
| C. oxlint | Very fast | Same limitation as B for custom type-aware rules |

**Decided: A**, published as `@outer-pale/chassis-eslint-config`, so each service gets the rules by bumping a dependency. Revisit B or C if they support custom type-aware rules.

#### 2.7 One source of truth for Node

- `.node-version` holds `26` in each repo. CI's `setup-node` reads it with `node-version-file`.
- `engines.node` is `>=26.0.0 <27` and is enforced with `engine-strict=true` in `.npmrc`.
- The Dockerfile `FROM` is updated by Renovate from the same version.
- A conformance check (ADR 18) fails when these disagree.

## Consequences

- **Positive:**
  - Services have no build step.
  - Production runs exactly the tested source.
  - Lint enforces architecture.
  - The Node version can't drift.
- **Negative:**
  - Enum-free, decorator-free TypeScript only.
  - Type errors are caught only by `tsc --noEmit` in CI and pre-commit. Running a service never type-checks it.
  - Some libraries ship decorators or CJS-only builds and are therefore out.
- **Library rule for later ADRs:** a dependency must work on Node 26 under ESM, without decorators, and must not need a TypeScript transform at run time.

### Confirm in the walking skeleton

- A service runs from `.ts` under Node 26 in the production image, with OTel's `--import` instrumentation working.
- `tsc --noEmit` with `erasableSyntaxOnly` rejects an enum in CI.

### Revisit when

- A required library needs decorators or a transform.
- Node changes the stability of type stripping.
- On the move to Node 28 LTS (October 2028), before Node 26's end of life in April 2029.
