# AGENTS

Read [README.md](./README.md) first for what Iki is, the package map, and the roadmap.

## Core Rules

- Keep the engine host-agnostic: `@ikijs/engine` depends only on `@ikijs/format`. It must never import a host framework (e.g. Charivo); hosts consume Iki through their own thin adapter.
- Preserve the layering: `@ikijs/format` (schema/types/validator) -> `@ikijs/engine` (runtime) -> examples / host adapters. Do not collapse these boundaries.
- `@ikijs/format` is the single source of truth for the `.iki` model contract. Engine code reads the format types; it does not redefine them.
- Validate external/model input in `@ikijs/format` and throw `IkiFormatError` with a path-qualified message. Never let unchecked data reach the renderer, and do not fail silently.
- Generator inputs — `rigPlan`, `turnTargets`, `patches` — are not part of the `.iki` contract; `@ikijs/editor` validates them and throws its own path-qualified errors (`RigPlanError`, `TurnTargetError`, `PatchError`).
- What suits one character is the work of the agent rigging it: it passes the choice as an input (landmarks, `rigPlan`, `customParts`, an option), or writes a script of its own for that character. Package code holds what is true of every character. When a rule would have to guess what a picture is, or needs constants tuned on a few characters, take it as an input or leave it to the agent's script.
- Match the surrounding style. Keep changes surgical — every changed line should trace to the request.
- Auto-rig changes (`packages/editor/src/auto-rig`): read the "Working on the rig" section of `packages/editor/AUTO-RIG.md` and the section you touch, and update it in the same commit. Changes there or in `packages/mcp/src` run `pnpm corpus:check` (`CONTRIBUTING.md`).

## README translations

- `README.md` is the reference; `README.ja.md` and `README.zh-CN.md` are its translations. Change `README.md` and update both in the SAME commit: same sections, links, code and tables, with the wording carried over into each language.
- A translated heading keeps the English heading's anchor on the line before it (`<a id="play-a-model"></a>`), so in-page links stay the English ones; a new or renamed heading gets its anchor in both.

## Format versioning

- `IKI_FORMAT_VERSION` identifies the `.iki` model contract.
- **Before 1.0**, v1 is unstable: the schema may change (including tightening or removing fields) without a version bump. The packages are published from 0.1.0 on, so such a change DOES reach users — a 0.x release can reject a model an earlier one accepted. Call it out in the changeset even though no bump is required.
- **From 1.0 on**, any breaking change to the `.iki` schema must bump `IKI_FORMAT_VERSION`.
- An older reader drops a new field without an error. When a model would be drawn wrong without the field, give the feature a name in `KNOWN_FEATURES` (`packages/format/src/validate.ts`), and have what writes the field list the name in the model's `requires`.

## Claude Code and Codex plugin

- `plugin/` is shared by Claude Code and Codex — the character-generation skills and `.mcp.json`. Claude Code uses `plugin/.claude-plugin/plugin.json`, the root `.claude-plugin/marketplace.json`, and `.claude/settings.json`. Codex uses `plugin/.codex-plugin/plugin.json`, `.agents/plugins/marketplace.json`, and `.codex/config.toml`. Keep shared skills and MCP configuration in `plugin/`; do not duplicate them per host. `.claude/` keeps only what is meaningless outside a checkout (`iki-visual-test`, also readable from Codex).
- Those skills document the auto-rig contract: the roles the cut writes, the `cut_layers_from_illustration`, `measure_layers` and `auto_rig_from_layers` schemas, the `render_poses` sweeps (its `sweep` and `sweeps` inputs and their presets, the files they write and the `SWEEP` lines), the parameter ids, and the rig-plan field catalog (`RIG_PLAN_FIELDS`, `describe_rig_plan`). Change one of those in `packages/` and update `plugin/` in the SAME commit — that co-location is why the plugin lives here instead of its own repo.
- Say each thing once, in the place whose job it is: a skill has the order of the steps and the judgement, a tool's description how to call it and read its result, `packages/mcp/README.md` the full spec. A path only some pictures or users take goes in a file of its own beside `SKILL.md`, read when it applies (`iki-import-illustration/layers.md`, `iki-character/skirt.md`); `SKILL.md` keeps what decides whether it does.
- Bump both plugin manifests' `version` together by hand, and `IKI_PLUGIN` in `plugin/.mcp.json` with them (the tool server writes it into each model's `generator.plugin`; a test holds the three equal). Keep their identity metadata aligned. The plugin is not an npm package, so it takes no changeset.
- Raise the `@ikijs/mcp` range in `plugin/.mcp.json` in a later commit, once npm serves the release (the registry lags minutes): one commit with the plugin version bump, pushed straight to `main` without a PR. More plugin gotchas: `plugin/README.md`.

## Validation

- Run `pnpm verify` (build + typecheck + format:check) for repo-wide validation.
- Never read the full output of long build commands — check the exit code, or `tail` the summary.
- Run tests from the root (packages have no `test` script). When adding a slow test, also run `pnpm test:coverage`: CI's coverage run can time it out.
- `pnpm test:cut` and `pnpm corpus:check` take minutes each. Run only the test files that cover the change (`pnpm vitest run <files>`), once after the last edit to them. The full `pnpm test` is CI's on the push: don't run it here first. `pnpm corpus:check`, which CI does not run, happens once before the work is merged, where the Core Rules ask for it. A red `main` releases nothing to npm, but Pages deploys without waiting for CI: fix it before anything else.
- CI skips the tests for a push of package versions, the plugin's manifests, changesets and Markdown alone after a commit whose CI passed (`scripts/ci-scope.mjs`). Let that commit's CI finish first, or the push runs them all.
- A push to `main` runs CI and Pages, and Release once CI has passed there (it opens the release PR while a changeset is pending, else runs `pnpm release`, which builds and publishes without testing again); watch all three to the end. Pages caching: `CONTRIBUTING.md`.
- The release PR (`chore: release packages`) needs no wait for its own CI run: merge it once `gh pr diff <n> --name-only` lists only `package.json`, `CHANGELOG.md` and removed `.changeset/*.md` files, and CI passed on the `main` commit it was built from.

## Versioning (packages)

- Publishable packages (`@ikijs/*`, excluding the private examples `@ikijs/playground` and `@ikijs/editor-app`) use Changesets. Add one with `pnpm changeset` when a package changes in a way that should reach npm.
- Use `minor` for public API or `.iki` format-contract changes, `patch` for fixes and non-breaking updates.
- `@ikijs/engine` is only a devDependency of `@ikijs/mcp` (bundled at build time into the `render_poses` page script and into the Node build, for the fold report `auto_rig_from_layers` and `render_poses` return), so Changesets never releases mcp for an engine change; one that should reach the render page or the fold report needs an `@ikijs/mcp` patch changeset of its own.
- Do not add a changeset for example-only or docs-only changes.
