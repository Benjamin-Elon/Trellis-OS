# Developing TrellisOS

Run the commands below from `drawio-desktop` with Node.js 22.12 or newer and npm 10. Use `npm.cmd` on Windows if PowerShell blocks the npm script.

## Install and run

```sh
npm ci
npm run electron:install
npm start
```

The desktop project disables automatic install scripts in its local `.npmrc`. This lets npm 10 use the SQLite binaries included for Windows, Linux and macOS on x64 and ARM64 without invoking a compiler during installation. The second command installs the pinned Electron distribution. Repeat it after each clean install. Packaging still uses electron-builder's native rebuild step and requires a platform toolchain, including Visual Studio with Desktop development with C++ on Windows.

Use `npm install` for intentional dependency changes. Review and commit both `package.json` and `package-lock.json`. Check whether new dependencies need explicit installation steps. The [Android companion](android-companion/README.md) and [optional narration generator](docs/narration.md) have separate installations and lockfiles.

To [test The Grand Exchange with a populated marketplace](docs/development-exchange.md), run `npm run dev:populate` once and sign in with your development identity. Confirmed transfers to and from existing projects update their actual inventory. Subsequent `npm start` launches keep your changes.

## Test

```sh
npm ci --prefix android-companion --ignore-scripts
npm run plugins:check
npm run test:architecture
npm run test:release-prepare
npm test
```

Install the [icon test dependencies](requirements-icons.txt) with `python -m pip install -r requirements-icons.txt` before the desktop suite. See [test suites](docs/test-suite.md) for environment requirements and [Electron fixtures](docs/electron-test-processes.md) for isolated tests and previews.

## Build without publishing

Prepare the verified Syncthing distribution for the target, then run the local builder with publishing disabled. For example, to build on Linux x64, run

```sh
npm run syncthing:prepare -- linux x64
npm exec --offline -- electron-builder --config electron-builder-linux-mac.json --linux AppImage deb --x64 --publish never
```

The offline flag limits npm's executable lookup. The builder may still download platform tools. The `release-*` scripts can publish assets and are reserved for release jobs.

## GitHub Actions and releases

[Shared architecture](../.github/workflows/trellis-architecture.yml) checks plugin registration and contracts on pushes and pull requests. [Linux qualification](../.github/workflows/linux-qualification.yml) and [Linux package qualification](../.github/workflows/linux-package-qualification.yml) exercise focused tests and unpublished artifacts on their respective qualification branches.

Maintainers can run `npm run release:prepare -- --dry-run --bump patch` from a clean branch with the configured origin. It reinstalls dependencies and runs tests without changing versions, committing, tagging or pushing. Use `npm run release:prepare -- --help` for exact versions and other bump options.

A real release updates both version files, commits them together, creates an annotated tag and pushes the branch and tag. The [release workflow](../.github/workflows/release.yml) checks both version files against the tag and tests the source before creating a draft and building Windows, Linux and macOS assets. Review the installers, updater metadata and signing status before publishing.
