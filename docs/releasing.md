# Releasing

Making a release and adopting it are separate steps. A release builds a
version and makes it available; nothing runs it until a machine's
configuration is pointed at it.

## Making a release

Run the Release workflow (`.github/workflows/release.yml`) on `main`:
Actions → Release → Run workflow, or

```sh
gh workflow run release.yml -R mdr/taxa --ref main -f version=X.Y.Z
```

It releases the commit at the tip of `main`. It refuses unless:

- `CHANGELOG.md` has something under `## Unreleased`;
- the version is `X.Y.Z` and later than the last release's;
- no tag `vX.Y.Z` exists yet;
- CI has passed on that commit.

Then it:

1. writes the release notes (below);
2. moves what's under `## Unreleased` in `CHANGELOG.md` under
   `## X.Y.Z (date)`, leaving Unreleased empty;
3. sets `"version"` in every `package.json`, commits `Release vX.Y.Z` to
   `main` and tags it `vX.Y.Z`;
4. builds, from the tag, `taxa-server` and `taxa` for x86_64 Linux and
   `taxa` for Apple silicon, and pushes them to the `mdr-taxa` Cachix cache;
5. publishes the GitHub release.

Pull afterwards: `main` has moved on by the version commit.

### Choosing the number

Before 1.0:

- patch (`0.1.1`): fixes only;
- minor (`0.2.0`): new features, a database migration, or a change to
  `services.taxa`'s options.

### The changelog

`CHANGELOG.md` says what's changed for whoever uses Taxa, in plain words.
Each change they'd notice adds a line under `## Unreleased`, in the commit
that makes it, under `### New`, `### Changed` or `### Fixed`.

### What the release notes say

- **What's changed**: the Unreleased section of `CHANGELOG.md`, its
  `### New`, `### Changed` and `### Fixed` as the notes' first headings.
- **Upgrading**: the migrations added since the last release, if any, and
  whether `services.taxa` (`nix/module.nix`, `nix/dump-before-upgrade.nix`)
  changed. This is what someone deploying needs to know first.
- **Installing**: what to pin, and the cache's address and key.
- **Commits**: the commits since the last release, for reference.

### The version a build reports

`taxa health` and the server's startup log report `version+commit`, such as
`0.1.0+26109f9`. Between releases, `main` still carries the last release's
version, so a build of `main` reports that version with a later commit.

## Raising the minimum client

`TAXA_MIN_CLIENT` is the oldest client the server answers, per kind:
`web/0.17.0, cli/0.16.0`. Unset, any is let through. A client older than its
kind's minimum gets `426` with problem `CLIENT_TOO_OLD`; the web app then
offers to update, and the CLI says to upgrade. Raise it in the release that
makes a change old clients can't read (a new enum value, say) and deploy the
new web build with it. Callers that don't send `X-Taxa-Client` (curl, older
agents) are never turned away.

## The cache

`mdr-taxa` on Cachix is public; CI pushes to it with the `CACHIX_AUTH_TOKEN`
repository secret. A machine that trusts it downloads releases instead of
building them:

```nix
nix.settings = {
  extra-substituters = [ "https://mdr-taxa.cachix.org" ];
  extra-trusted-public-keys = [
    "mdr-taxa.cachix.org-1:tHW34mvFiWUUPwC1vjS+FQji6A7HvH9u/bOVbpW+OEI="
  ];
};
```

## Adopting a release

A machine follows a release through a flake input pinned to its tag:

```nix
inputs.taxa.url = "github:mdr/taxa/vX.Y.Z";
```

`packages.<system>.taxa` is the CLI and `nixosModules.default` the server
(`services.taxa`). To move to a new release: change the tag, run
`nix flake lock`, and deploy. The CLI and the server can follow different
releases through two inputs.

When a new server package first starts, `services.taxa`:

1. dumps the database to `/var/lib/taxa/before-upgrade/` (keeping the newest
   five), unless `dumpBeforeUpgrade.enable` is off;
2. starts the server, which applies any new migrations before serving.

## Rolling back

Pin the previous tag and deploy. Migrations only go forwards, so if the
release you're leaving migrated the database, the older server may not
understand it: restore the dump taken before the upgrade, with
`pg_restore --clean`, while the server is stopped. Anything written since that dump is lost.

### A broken service worker

The web app's service worker (`src/update/service-worker.ts`) keeps the
app's files on each device, so a bad build can stay on phones after it's
been rolled back from the server. Rolling back is normally enough: the
older build's worker is new to the devices, and they take it as an update.

If the worker itself is broken (devices never fetch a new version), deploy
a build whose `sw.js` has no `fetch` handler and calls `skipWaiting()`:
devices take it at their next check, and from then on load everything from
the server. Never send `Clear-Site-Data: "storage"` to fix it: that deletes
the device's database too, and with it any unsent drafts and, later, unsent
changes (docs/offline.md, section 11).
