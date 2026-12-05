# Git Package validation and pilot release

The pilot is an independently named **Pi Git Package**; `private: true` is a guard against npm publication. A Git checkout contains repository history and source, not just files selected by `npm pack`. The explicit Pi manifest exposes one extension and no skills, prompts or themes.

## What the local test proves

From a development checkout on macOS:

```sh
node test/p6/git-package-macos.mjs "$CACHE" "$SNAPSHOT"
```

`CACHE` and the optional four-file `SNAPSHOT` have the [visual lab](p5-visual.md) contract. This driver uses actual Pi CLI package commands, Git and npm in a private temporary HOME/agent-dir/cwd. **The Git transport in this test is intentionally local**: only its children map a fixture URL to a disposable Git repository. Cold public npm artifacts are represented by a checksum-verified frozen registry on localhost. No credentials, hosted repository or production settings are required.

| Case | Acceptance evidence (macOS arm64, Pi 1.8.0) |
|---|---|
| Install | An unreachable source cannot be counted as an installed command. A cold, offline dependency cache fails explicitly; supplying the local source and warm cache allows a clean install. RPC command provenance points at the Pi-managed checkout, not `-e` or the development tree. |
| Contents | Only resvg-js and the platform-native binary in production node_modules; a valid PNG, bundled schema/defaults and upstream license/notice bytes. The Pi loader applied all ten default display leaves without creating user JSON and rejected an invalid padding value. |
| Update | Both the default branch and a named moving branch fast-forwarded to the expected Git SHA. Package version alone is insufficient. Pi offline update can skip work with exit 0. A warm checkout can render offline. |
| Rollback | Remove/reinstall at an earlier Git SHA in the **test only**, then restore the sole original npm source and render it. The rollback fixture uses the integrity-checked upstream 0.6.0 artifact, **not a claim about live npm latest**. Reinstall the fork; both preference files retain their bytes and mtime. |
| Companions and isolation | The managed fork also ran with four prewarmed test peers, a supplied theme, Codemode and unique resource origins. Only synthetic loopback requests; equality with the true no-body-extension control, not an unconditional provider guarantee. [Full protocol](model-isolation.md). |

## Separate hosted-release gate

1. Review all reachable commits, author/committer metadata, trees, binary provenance, workflows and notices. Keep the MIT notice and third-party licenses. A safe tip, an npm files list or a shallow client checkout does **not** make private data in ancestors safe to push.
2. Publish only an approved pilot ref. Do not merge to stable main, push other branches/tags, force-push or publish npm packages for the pilot. The historical Claude tooling is not its installer.
3. **After** the public branch exists, run the same gate with `node test/p6/git-package-macos.mjs "$CACHE" "$SNAPSHOT" --hosted "$INITIAL_SHA" "$FINAL_SHA"`. Both SHAs must be reviewed consecutive commits, with the second checked out in the development tree. The first must be advertised at startup. After the test reports `HOSTED-READY-FOR-FAST-FORWARD`, the separate publisher may fast-forward the remote; the test process cannot push. Use a new HOME, agent-dir, cwd and no other source. No publisher credentials, `gh` config, SSH agent/keys, credential helpers, prompts, URL rewrites or `-e`. Assert the anonymous remote ref, installed checkout HEAD, Pi list and the sole command's actual origin. The hosted test performs a genuine public Git transfer. It may use a credential-free loopback transport for connectivity and warm, integrity-checked npm dependency artifacts. Its rollback npm registry remains frozen at the known original; it does not certify the current registry latest. A local Git mirror cannot pass this hosted gate.
4. Exercise a real approved fast-forward on the floating pilot ref and repeat the content, compatibility, failure/recovery, config preservation and rollback checks. Do not mistake a no-op update for a tested transition. Until the hosted gate passes, do not switch a live profile.
5. A device-specific trial should replace the original source, not append a competing renderer. Keep installation declarations, personal JSON, backups and any device selector in the device's configuration management, outside this repository. The terminal owns fonts and window settings. Keep a usable original source, record the previous SHA and only touch the intended files. Reverting the declaration and restarting restores the original; `/body-render off` only returns to native rendering.
6. Windows hardware acceptance and wider deployment are independent decisions. Only after those gates and maintainer approval should a stable default branch become the distributed source.
