# Development

Build instructions and development setup for contributing to Graph Explorer. For system design and key libraries, see [Architecture](https://aws.github.io/graph-explorer/references/architecture/).

## Requirements

- pnpm 12.8.1, pinned by `packageManager`
- node, pinned by `.node-version`

### Node Version

`.node-version` pins the Node.js version used for development, CI, and the Docker image. Use [Vite+](https://viteplus.dev), [fnm](https://github.com/Schniz/fnm), or [nvm](https://github.com/nvm-sh/nvm) to switch to it:

```bash
vp env use                    # Vite+
fnm use                       # fnm
nvm use $(cat .node-version)  # nvm only reads .nvmrc, so pass the version
```

Otherwise, install the version in `.node-version` from [nodejs.org](https://nodejs.org/en/download).

### pnpm version

`packageManager` in the root `package.json` pins the exact pnpm version, and you do not have to match it yourself. Any pnpm 11 or newer reads that field and hands the command to the pinned version, so install pnpm however you like and let it switch:

```bash
brew install pnpm            # or any method from https://pnpm.io/installation
pnpm --version               # prints the pinned version, not the one you installed
```

A global [Vite+](https://viteplus.dev/guide/) CLI also works. Its `pnpm` shim uses your installed pnpm by default; run `vp env on pnpm` to have it download the version in `packageManager` instead.

### Upgrading pnpm

Three files carry the pnpm version itself:

- `packageManager` in `package.json`, which self-managing pnpm resolves locally and Vite+ resolves in CI and the Docker build.
- `pnpm-lock.yaml`, which records the version under `packageManagerDependencies` plus an `integrity` for `pnpm` and for each `@pnpm/exe.*` platform package. `pnpm install` regenerates these entries; never hand-edit them. A hand-edited `packageManager` makes pnpm run the version you typed and rewrite these entries, even under `--frozen-lockfile`, so review a `packageManager` change as a toolchain change.
- The pnpm requirement at the top of this document.

To upgrade:

1. Run `pnpm self-update <version>` from the repo root, which rewrites `packageManager`.
2. Update the pnpm requirement at the top of this document to the same version.
3. Run `pnpm install` to update the lockfile.
4. Run `pnpm checks` and `pnpm test` to confirm nothing else broke.
5. Commit `package.json`, `pnpm-lock.yaml`, and this document together.

`.github/workflows/ci.yml` and the `Dockerfile` both get pnpm through Vite+, which reads the version from `packageManager`, so a pnpm bump needs no workflow or `Dockerfile` edit. CI uses [`voidzero-dev/setup-vp`](https://github.com/voidzero-dev/setup-vp), and the image builds in the Vite+ image. On a major bump, check the "Set up Vite+" step and the Docker build on the pull request. If the Vite+ that runs pnpm there cannot run the new pnpm major, upgrade it first: the `vite-plus` entry in `pnpm-workspace.yaml` for the "Set up Vite+" step, or the image tag and digest in the `Dockerfile` for the Docker build. The image only supplies the global `vp`, which runs `vp install` itself and hands `vp run build` to the project's installed `vite-plus`. So the image tag can differ from the `vite-plus` entry in `pnpm-workspace.yaml`, and Dependabot bumps each on its own. To finish Dependabot's `vite-plus` pull request, see [Upgrading Vite+](#upgrading-vite). A new Vite+ major is a hand upgrade of both.

A major bump is also where `pnpm-workspace.yaml` deserves a read. Since pnpm 12, a key that pnpm does not recognize fails the install with `ERR_PNPM_UNRECOGNIZED_WORKSPACE_SETTINGS` instead of being ignored. So a setting removed or renamed upstream stops the install rather than quietly doing nothing. `pnpm config list` prints the `pnpm-workspace.yaml` settings pnpm resolved, which is the quickest way to check, though it lists neither pnpm's defaults nor anything from `.npmrc`.

### Upgrading Vite+

Dependabot bumps `vite-plus` in `pnpm-workspace.yaml` but not the `vite` catalog entry beside it, so its pull request is finished by hand:

1. Set the `vite` catalog entry to the alias that `vite-plus` release declares, which `pnpm view vite-plus@<version> dependencies.vite` prints. Since Vite+ 1.7.0, the `@voidzero-dev/vite-plus-core` version encodes the bundled Vite version, such as `8.3.8000` for Vite 8.3.8, so it no longer matches the `vite-plus` version.
2. Run `vp install`, which also refreshes the Vite+ block in `AGENTS.md`.
3. If the install fails with a trust downgrade for `tsrs`, the new release bundles a different `tsrs`, which `pnpm view vite-plus@<version> dependencies.tsrs` prints. Confirm on npm that the version is a trusted-publisher release with provenance, then add a `trustPolicyExclude` entry for that exact version to `pnpm-workspace.yaml`, with its reason in a comment. Drop the entry once `vp install` succeeds without it. The cause is tracked in [tsrs#945](https://github.com/oxc-project/tsrs/issues/945).
4. Run `pnpm checks` and `pnpm test` to confirm nothing else broke.
5. Commit `pnpm-workspace.yaml`, `pnpm-lock.yaml`, and `AGENTS.md` to the Dependabot pull request.

### Tooling

[Vite+](https://viteplus.dev) runs linting, formatting, type checking, tests, and the pre-commit hook. It's a dev dependency, so `pnpm install` is all the setup it needs. Run `pnpm checks` for lint, format, and type checks, `pnpm test` or `pnpm test:watch` for tests, and `pnpm lint` or `pnpm format` to fix issues. A global `vp` CLI is optional; without one, `pnpm exec vp` works.

- If the pre-commit hook never runs, or `pnpm install` prints `core.hooksPath is already set`, the Vite+ hook isn't installed, because your clone or global Git config points hooks somewhere else. Clones from before the switch to Vite+ still point at Husky. Run `git config --unset core.hooksPath` (add `--global` if the value is global), then `pnpm run prepare`.
- In VS Code, install the recommended Vite+ extension pack. In Zed, install `oxc-zed`.

## Run in development mode

Install any missing or updated dependencies.

```bash
pnpm install
```

Start the development servers.

```bash
pnpm dev
```

Launch your web browser of choice and navigate to

```
http://localhost:5173
```

At this point, Graph Explorer should be successfully running and it is asking you for connection details. This part is specific to your personal setup.

> [!IMPORTANT]
>
> The Vite dev server listens on `localhost` and the proxy server on `127.0.0.1`, so only this machine can reach them. The Vite dev server forwards API requests to the proxy server. To open the dev server from another device, such as a phone or a virtual machine, run `pnpm dev --host`. The dev server then serves plain HTTP on every network interface, which other machines on your network can reach unless your network rules block the port you set, or `5173` by default. That is outside [Supported Hosting](https://aws.github.io/graph-explorer/references/security/#supported-hosting), so limit who can reach the port. To let other machines reach the proxy server directly too, as earlier releases did, set [`PROXY_SERVER_LISTEN_ADDRESS`](https://aws.github.io/graph-explorer/references/configuration/#proxy_server_listen_address) to `::`.

On macOS, only root can listen on ports below 1024 on `127.0.0.1`, so the proxy server stops at startup on the default port `80` with a permission error. Add `PROXY_SERVER_PORT=9250` to `packages/graph-explorer/.env.local`, which the dev server reads too. See [`PROXY_SERVER_PORT`](https://aws.github.io/graph-explorer/references/configuration/#proxy_server_port).

## Run several worktrees at once

`pnpm dev` uses the same ports in every checkout, so two Git worktrees can't run it at the same time. [Portless](https://github.com/vercel-labs/portless) is an optional tool that gives each worktree its own ports and a stable, named `.localhost` URL. The repo carries its settings in `portless.json`, and you install and manage Portless yourself. `pnpm dev` works as before.

### Set up Portless

Install Portless 0.19.0 or later globally, then start its proxy as the [Portless docs](https://github.com/vercel-labs/portless) describe.

```bash
pnpm add -g portless
```

Keep the proxy and the `portless` command on the same version. An older proxy that is still running can stop picking up new routes, so the URL returns a 404. `portless --version` prints the command's version. After you install or upgrade Portless, restart the proxy with `portless proxy stop` and then `portless proxy start`, with the options it runs with now. If you installed the proxy as a startup service with `portless service install`, run `portless service install` again instead, with the options it runs with now, since the service keeps starting the version it was installed from.

Keep the proxy reachable from this machine only. URLs that end in `.local` mean other machines on your network can reach it, which is outside [Supported Hosting](https://aws.github.io/graph-explorer/references/security/#supported-hosting). If you see them, restart the proxy without `--lan` or `--ip`: stop it with `portless proxy stop`, then start it again with `PORTLESS_LAN=0 portless proxy start` and its other options. If it runs as a startup service, run `PORTLESS_LAN=0 portless service install` again with its other options, without `--lan` or `--ip`, instead. Portless uses whatever proxy it finds running, so on a machine where other people have accounts, use `pnpm dev` instead.

### Run it

From the repo root, run:

```bash
portless
```

It reads `portless.json` and starts the Vite dev server and the proxy server. Open the URL it prints. The URL's shape depends on your proxy's settings. On an HTTPS proxy on port 443, the URLs are:

- From the main checkout: `https://graph-explorer.localhost`
- From a linked worktree: `https://<label>.graph-explorer.localhost`, where `<label>` is the last `/` segment of the worktree's branch name

A linked worktree on `main` or on a detached `HEAD` gets no label, so its URL is the main checkout's. Branches that end in the same `/` segment, such as `feature/export` and `fix/export`, get the same label. A branch named `api` gets the URL of the main checkout's proxy server. In each case, the second `portless` stops with an error that the name is already registered. Its `--force` hint doesn't work from the repo root. Set a label by hand to run it anyway, with `PORTLESS_PREFIX=<label> portless`.

The proxy server gets its own URL, with `api.graph-explorer` in place of `graph-explorer`, and the Vite dev server forwards API requests to it through `PORTLESS_URL_API_GRAPH_EXPLORER`, which Portless sets.

The browser keeps saved connections per origin, so each Portless URL has its own connection list, separate from the one at `http://localhost:5173`. On first use, it loads the default connection configured for that worktree, if there is one.

Press Ctrl+C to stop the dev servers. The Portless proxy keeps running, and it's yours to manage.

The docs site doesn't start under Portless. Portless starts every workspace package that has a `dev` script, and has no setting to leave one out, so `portless.json` points `packages/docs` at a script name it doesn't have. Run `pnpm docs:dev` for the docs site.

## Build for production

```bash
pnpm install
pnpm build
```

This builds the React client into static assets at `packages/graph-explorer/dist/`. The proxy server has no build step — Node runs its TypeScript source directly using [native type stripping](https://nodejs.org/en/learn/typescript/run-natively#native-type-stripping).

Start the proxy server, which also serves the built client assets:

```bash
pnpm start
```

> [!IMPORTANT]
>
> `pnpm start` serves plain HTTP on port `80` by default and listens on `127.0.0.1`, so only this machine can reach it. To serve other machines, put a reverse proxy that terminates TLS in front of it. A reverse proxy on the same machine connects to `http://127.0.0.1:<port>`. For one on another machine, set [`PROXY_SERVER_LISTEN_ADDRESS`](https://aws.github.io/graph-explorer/references/configuration/#proxy_server_listen_address) to the address of the interface it connects to, or to `::` to listen on every network interface as earlier releases did, and limit the port to the reverse proxy with network rules you provide. See [Supported Hosting](https://aws.github.io/graph-explorer/references/security/#supported-hosting).

On macOS, set [`PROXY_SERVER_PORT`](https://aws.github.io/graph-explorer/references/configuration/#proxy_server_port) to `1024` or higher in `packages/graph-explorer/.env.local`, as for `pnpm dev`.

## Serve HTTPS from source

Serving HTTPS from source works with `pnpm start`. `pnpm dev` forwards API requests to the proxy server over HTTP, so keep HTTPS off for `pnpm dev`. Generating the certificate needs the `openssl` CLI on your `PATH`, which `openssl version` checks.

With [`PROXY_SERVER_HTTPS_CONNECTION`](https://aws.github.io/graph-explorer/references/configuration/#proxy_server_https_connection) set to `true` in `packages/graph-explorer/.env.local`, the proxy server sets up a self-signed certificate in `packages/graph-explorer-proxy-server/cert-info` when it starts, as the Docker image does. Set `HOST` to name it, such as `HOST=localhost` in `packages/graph-explorer/.env.local` or `HOST=localhost pnpm start`. Later starts reuse it while it names `HOST` and hasn't expired, as described in [HTTPS Connections](https://aws.github.io/graph-explorer/references/security/#https-connections), and your own `server.key` and `server.crt` in `cert-info` are served as they are. Git ignores the generated files. On macOS, also set [`PROXY_SERVER_PORT`](https://aws.github.io/graph-explorer/references/configuration/#proxy_server_port) to `1024` or higher.

## Build and run with Docker

You can also build and run Graph Explorer as a Docker image from source.

```bash
docker build -t graph-explorer .
```

The build pulls the Vite+ image from `ghcr.io` and the Amazon Linux base from `public.ecr.aws`. Behind a registry allowlist or proxy, allow or mirror both.

Run the container over HTTP for local use, published on `127.0.0.1` so other machines can't reach it:

```bash
docker run -p 127.0.0.1:80:80 \
  --name graph-explorer \
  --env PROXY_SERVER_HTTPS_CONNECTION=false \
  graph-explorer
```

Then open [http://localhost/explorer](http://localhost/explorer) in your browser.

## Run the documentation site

The user docs at https://aws.github.io/graph-explorer/ are built from `packages/docs`. To preview them while you edit:

```bash
pnpm docs:dev
```

`pnpm docs:build` builds the site into `packages/docs/dist` and checks that every internal link and anchor resolves and that every alert renders. CI runs it on every pull request.

### Publish the documentation site

The site describes the highest published release, not `main`. `.github/workflows/deploy-docs.yml` builds it from that release's branch, such as `3.4.x` for `v3.4.0`. A merge to `main` doesn't change the site.

The workflow runs when one of these happens:

- Someone pushes to a release branch, including the push that creates it.
- Someone runs `gh workflow run deploy-docs.yml --ref <branch>`, such as `--ref 3.4.x`.

Only a run on the head commit of the highest release's branch builds and deploys, so a push to an older release branch leaves the site as it was. A push triggers the workflow only when its commit has the version of the workflow file that builds release branches. A release branch cut from `main` has it.

Docs for a new feature merge to `main` with the feature and go live with the release that ships it. To fix the docs for behavior that has already shipped, such as a wrong step or a typo:

1. Merge the fix to `main`.
2. Cherry-pick the commit onto the branch of the highest release, such as `3.4.x`, and open a pull request against that branch.

The site updates when the second pull request merges.

When you publish a release that becomes the highest release, push its `X.Y.x` branch from the release tag after you publish. The push deploys the site. Publishing a release doesn't run the workflow, so if the branch already existed, make sure it contains the release tag's commit, then run `gh workflow run deploy-docs.yml --ref X.Y.x`. Until the branch exists, the site keeps the docs of the previous release, and any run of the workflow warns that the branch is missing. A patch for an older minor leaves the site as it was.

A run on another ref skips, a run on an older commit of the highest release's branch stops, and every run waits while that branch is missing or its head doesn't contain the release tag's commit. So tag each patch release on a commit of its `X.Y.x` branch. A squash merge doesn't bring a tag's commit into the branch's history, so if a release was tagged elsewhere, publish a patch release tagged on the branch to deploy again. Deploys wait in one queue and check the plan again before they publish. The `github-pages` environment accepts deploys from branches that match `[0-9]*.[0-9]*.x`.

## Managing dependencies

If you need to add, remove, or update a dependency you can easily do so from the root folder in the CLI:

```bash
# Adding a package for the react app
pnpm add react --filter graph-explorer

# Adding a dev only dependency for the server app
pnpm add -D supertest --filter graph-explorer-proxy-server
```

### Share one pnpm store across worktrees

pnpm's [global virtual store](https://pnpm.io/git-worktrees) lets every checkout link to one shared copy of each package instead of its own copy in `node_modules`. It is optional, and the Docker build uses the default layout. Use it only when every worktree that shares the store is code you trust.

To opt in, set the environment variable in your shell profile:

```bash
export pnpm_config_virtual_store_type=global
```

Then run `pnpm install` in each checkout. Set the variable for every pnpm command. When it is missing, pnpm reinstalls the default layout before commands such as `pnpm exec`.

The global store has no hidden hoisting, so TypeScript finds only the packages that each dependency declares. When a dependency's types import a package that it doesn't declare, `vp check` fails only in this layout. CI runs `pnpm checks` in both layouts to catch it. To fix it, add the missing package to `packageExtensions` in `pnpm-workspace.yaml`, as the existing entries do: an optional `peerDependencies` entry for a package the app already depends on, such as `@types/react`, or a `dependencies` entry otherwise. Then run `pnpm install` and commit `pnpm-lock.yaml`.

## Releases

### Preparation of a release

The root `package.json` and each package under `packages/` have their own `version` property, and a release keeps them all the same. The UI shows the version from `packages/graph-explorer/package.json`, and the release image is tagged from the root `package.json`.

Set the version in all of them with one command:

```bash
pnpm release:version 1.2.3
```

It takes a plain `X.Y.Z` version, changes only the `version` value in each file, and prints the files it updated. A test fails whenever any `package.json` in the repository has a different version from the root.

### Publishing a release image

Once the `v<version>` tag exists, dispatch the release run of `build_docker.yml` on it:

```bash
gh workflow run build_docker.yml --ref v1.2.3 -f image_tag=release
```

The run pushes `sagemaker-1.2.3` before `1.2.3`, plus `latest` and `sagemaker-latest` when 1.2.3 is the highest version, then checks that every tag of the release points to one image. ECR Public can return a moved tag's old image, or nothing for a new tag, for a short while after a push, so the check reads the tags again for up to two minutes before it fails. If a run stops after pushing some of the tags, dispatch it again. The rerun pushes only the tags that don't point to the image already published, retagging that image, since a new build would get a different digest. It refuses when every tag already points to that image, since there is nothing left to push. So when every push worked and only the final check failed, run the check by hand from the repository root instead of dispatching again, leaving out `latest` and `sagemaker-latest` when a newer version is published:

```bash
IMAGE=public.ecr.aws/neptune/graph-explorer node scripts/releaseImage.ts verify sagemaker-1.2.3 1.2.3 latest sagemaker-latest
```

The run also refuses when the version's published tags point to different images, since it can't tell which one to finish. To finish by hand, with push access to the repository on ECR Public:

1. Pick the image to keep, usually the one `1.2.3` points to. `docker buildx imagetools inspect public.ecr.aws/neptune/graph-explorer:1.2.3` prints its digest.
2. Point the version's tags at it, `sagemaker-1.2.3` first. If the loop stops at a tag, fix the error and run the loop again, since retagging a tag that already points to the image changes nothing.

   ```bash
   aws ecr-public get-login-password --region us-east-1 | docker login --username AWS --password-stdin public.ecr.aws
   tags=(sagemaker-1.2.3 1.2.3)
   for tag in "${tags[@]}"; do
     docker buildx imagetools create --prefer-index=false --tag "public.ecr.aws/neptune/graph-explorer:$tag" "public.ecr.aws/neptune/graph-explorer@<digest>" || { echo "Stopped at $tag"; break; }
   done
   ```

   When 1.2.3 is newer than every other published `X.Y.Z` tag, compared by number so that 1.10.0 is newer than 1.9.0, point `latest` and `sagemaker-latest` at it too, in the same shell:

   ```bash
   for tag in latest sagemaker-latest; do
     docker buildx imagetools create --prefer-index=false --tag "public.ecr.aws/neptune/graph-explorer:$tag" "public.ecr.aws/neptune/graph-explorer@<digest>" || { echo "Stopped at $tag"; break; }
   done
   tags+=(latest sagemaker-latest)
   ```

3. In the same shell, from the repository root, check that the tags point to one image:

   ```bash
   IMAGE=public.ecr.aws/neptune/graph-explorer node scripts/releaseImage.ts verify "${tags[@]}"
   ```

Once the check prints one digest, the release is finished, so don't dispatch the run again.

## Supply chain security

The `pnpm-workspace.yaml` file includes several settings that harden the project against supply chain attacks. These may cause `pnpm install` to fail when adding new dependencies, which is intentional.

- **`minimumReleaseAge`** — Newly published package versions are blocked for 24 hours, giving the community time to discover and report compromised releases.
- **`allowBuilds`** — A map giving each dependency that wants to run a build script (e.g. `postinstall`) an explicit `true` or `false`. Anything absent from the map fails the install, because pnpm's own `strictDepBuilds` is on by default.
- **`blockExoticSubdeps`** — Transitive dependencies cannot resolve to git repositories or raw tarball URLs. Only direct dependencies in `package.json` may use exotic sources.
- **`trustPolicy`** — Refuses to install a package version whose publish-time trust evidence (provenance, signatures) is weaker than a previously published version of that package.
- **`trustPolicyExclude`** — Exact package versions exempt from `trustPolicy`, each with its reason in a comment. It's unset today. Earlier Vite+ releases needed it for the `tsrs` version they bundled, because `tsrs` was first published with a stronger method than its later releases, so pnpm read those releases as a downgrade.

If `pnpm install` fails due to one of these checks, evaluate whether the dependency is safe and update `pnpm-workspace.yaml` accordingly.

## Local environment overrides

Create a `.env.local` file in `packages/graph-explorer/` to set environment variables on your machine. Git ignores it.

Example `packages/graph-explorer/.env.local`:

```
GRAPH_EXP_DEV_PORT=5174
PROXY_SERVER_PORT=8082
```

`pnpm dev` and `pnpm start` also read a `config.json` at the repository root for the Default Connection settings and `PROXY_SERVER_HTTPS_CONNECTION`, as the Docker image reads `/graph-explorer/config.json`. With `CONFIGURATION_FOLDER_PATH` set, they read the `config.json` in that folder when it has one, and stop at startup when the repository root has a different one too. Git ignores the one at the repository root. See [Precedence](https://aws.github.io/graph-explorer/references/configuration/#precedence) for how it combines with `.env.local` and `.env`.

## Environment variables

See the [Configuration Reference](https://aws.github.io/graph-explorer/references/configuration/) for all available environment variables including application settings and default connection options.

## Development-only environment variables

These variables only affect the local development server (`pnpm dev`) and have no effect on production builds or Docker.

### `GRAPH_EXP_DEV_PORT`

Sets a fixed port for the Vite development server. When set, `strictPort` is enabled — Vite will fail with an error if the port is already in use rather than silently selecting another port. This ensures the dev server runs on the exact port you intend.

Example: `5174`

- Optional
- Default: Vite's default behavior (auto-selects an available port starting at 5173)
- Type: `number`

## Using self-signed certificates with Docker

- Self-signed certificates will use the hostname provided in the `docker run` command, so unless you have specific requirements, there are no extra steps here besides providing the hostname.
- To serve certificate files you made or changed, mount them into `cert-info` as described in [Using your own certificates](https://aws.github.io/graph-explorer/references/security/#using-your-own-certificates). Startup needs no changes.
- If you only serve one of either the proxy server or Graph Explorer UI over an HTTPS connection and wish to download from the browser, you should navigate to the one served over HTTPS to download the certificate.
- The other certificate files can also be found at /packages/graph-explorer-proxy-server/cert-info/ on the Docker container that is created.

## Using self-signed certificates on Chrome

See [Trusting the self-signed certificate](https://aws.github.io/graph-explorer/references/security/#trusting-the-self-signed-certificate) in the security reference.

## Troubleshooting

- For more detailed logs, set `LOG_LEVEL=debug`. See [Logging](https://aws.github.io/graph-explorer/references/logging/).
- If Graph Explorer crashes, you can recreate the container or run `pnpm start`
- If Graph Explorer fails to start, check that the provided endpoint is properly spelled and that you have access to from the environment you are trying to run in. If you are in a different VPC, consider VPC Peering.
