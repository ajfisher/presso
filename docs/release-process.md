# Release Process

Presso releases use semantic versioning, conventional commits, Release Please, GitHub Releases, and optional npm publishing.

## Package Strategy

The publishable packages are:

- `@ajfisher/presso-core`
- `@ajfisher/presso-runtime`
- `@ajfisher/presso-export`
- `@ajfisher/presso-create`
- `create-presso` (the `npm create presso` entry point)
- `@ajfisher/presso-server`

These packages are released as a linked set. They should share the same version, and internal workspace dependencies must use semver ranges such as `^0.2.0`, never `file:` or `workspace:` ranges. Local workspace linking is handled by npm workspaces.

## Conventional Commits

Release Please reads merged commits on `main` and derives changelog entries and version bumps from conventional commit messages:

- `fix:` creates a patch release.
- `feat:` creates a minor release, including while Presso is still pre-1.0.
- `feat!:` or a `BREAKING CHANGE:` footer creates a major release.
- `docs:`, `test:`, `refactor:`, and `chore:` appear in history but do not usually drive a release unless they include a breaking-change marker.

Release Please is configured with `bump-minor-pre-major: true` and
`bump-patch-for-minor-pre-major: false`, so `feat:` commits move Presso from
`0.1.x` to `0.2.0` rather than creating another `0.1.x` patch release. This
keeps feature releases visible during the early framework phase.

Keep PRs squash/rebase friendly and use conventional commit subjects for every
commit that should affect release notes.

## Merge Strategy

Use the merge method that gives Release Please useful commit history:

- Small fixes and narrow changes can be squash-merged with one clear
  conventional commit subject.
- Release-bearing feature slices should keep curated conventional commits when
  those commits describe meaningful user-facing units. Work locally however is
  fastest, then tidy the branch before merge so the final history is useful.
- Avoid preserving `wip`, `fix tests`, review-only, or mechanically noisy
  commits on `main`. Fix those up before using a merge commit or rebase merge.

A good feature slice history looks like:

```text
feat(core): add structured background metadata
feat(runtime): add image-title layout hooks
feat(server): add reveal migration command
docs(theme): document CSS-first theme contract
```

That gives Release Please better changelog material than one broad squash commit
or many low-level implementation commits. Release Please reads commits more
reliably than PR summaries, so PR body detail should be treated as review
context, not as the primary changelog source.

When a slice is large enough to need editorial release notes, add a draft under
`docs/release-notes/` and link it from the feature PR. Use that draft to review
and improve the generated changelogs in the Release Please PR, but do not expect
Release Please to ingest the draft automatically.

If Release Please chooses the wrong version for a one-off release, add a
`Release-As: x.y.z` footer to a conventional commit before the release PR is
generated or updated. Use this sparingly; the config should handle normal
feature and fix releases.

## GitHub Release Flow

The `Release` workflow runs on pushes to `main`.

1. Release Please reads `release-please-config.json` and `.release-please-manifest.json`.
2. It opens or updates a release PR containing package version bumps, changelog entries, manifest updates, and internal dependency range updates.
3. Review the release PR like any other PR.
4. Merging the release PR creates Git tags and GitHub Releases.

Release Please is configured with the `node-workspace` and `linked-versions` plugins so the packages stay version-aligned.

Release Please must be able to parse its own release PR body after merge. Do not
replace the generated body with custom release prose. If release notes need
editorial improvement, update the generated package changelog entries or add
comments/review notes while preserving the Release Please body structure. If the
body format is broken, Release Please may merge the version bump without
creating the matching tags/releases, then open a follow-up release PR for the
next version.

## Local Release Checks

Run this before merging a release PR or publishing packages:

```bash
make release-check
```

This target:

- builds all packages
- verifies package metadata and publishable dependency ranges
- dry-runs npm package contents
- scaffolds a generated deck and proves the built CLI can build and transcript it
- installs packed scaffolders outside the workspace and exercises npm's create command

To write local package tarballs for inspection:

```bash
make release-pack
```

Tarballs are written under `.presso/packages/`.

## npm Publishing

npm publishing uses npm trusted publishing through GitHub Actions OIDC. Each publishable package, including `create-presso`, must have a trusted publisher configured on npm with:

- Provider: GitHub Actions
- Organization/user: `ajfisher`
- Repository: `presso`
- Workflow filename: `publish-npm.yml`
- Environment name: blank
- Allowed actions: `npm publish`

The `Publish npm Packages` workflow is still manual. It grants `id-token: write`, does not use `NPM_TOKEN` or `NODE_AUTH_TOKEN`, disables package-manager caching for the release build, runs `make release-check`, and then publishes all workspaces with public access.

To publish a release:

1. Open the `Publish npm Packages` workflow.
2. Run it once with `dry_run: true`.
3. If the dry run is clean, run it again with `dry_run: false`.
4. Verify npm shows the new versions and provenance/trusted-publishing metadata.

Keep the old npm automation token only while proving the first OIDC publish. After one successful trusted-publishing release, revoke that npm token and delete the GitHub `NPM_TOKEN` secret. Do not reintroduce token publishing unless trusted publishing is deliberately removed from every package.

Trusted publishing requires the workflow filename configured in npm to match exactly, `permissions.id-token: write`, and each published package's `repository.url` to match `https://github.com/ajfisher/presso.git`. See the npm trusted publishers docs: <https://docs.npmjs.com/trusted-publishers/>.

## Consumer Install Path

After packages are published, deck authors should be able to run:

```bash
npm create presso@latest my-talk
cd my-talk
npm install
presso dev
```

If your shell can't find `presso` after installation, prefix the command
with `npx` to use the deck's local CLI, for example `npx presso dev`.

`npm create presso` resolves to the unscoped `create-presso` package, whose CLI
calls the existing `@ajfisher/presso-create` implementation. The original
`npx @ajfisher/presso-create@latest my-talk` command remains supported.

Before advertising the new command, publish `create-presso` and configure its
trusted publisher using the settings above. The first publication and npm account
setup are separate release steps; merging the wrapper does not make the command
available on npm. Include the new package in the next linked release, and verify
the registry command from a clean directory after publishing.

The release checks pack and install both scaffolder packages in a temporary
consumer outside the repository, then run `npm create presso@<version>` offline.
They verify generated files and semver dependencies, reject non-empty targets,
and build the resulting deck. The pinned version exercises npm’s create mapping
without requiring an unpublished `latest` tag.

Existing decks should be able to update with:

```bash
npm update @ajfisher/presso-server
```

Minor and patch releases should preserve existing authoring formats and CLI commands. Breaking authoring, config, route, or package API changes require a major release and migration notes in the GitHub Release.
