# Compatibility and release gates

The Git baseline is the upstream [v0.6.0 commit](https://github.com/JeffeyChou/pi-better-render/tree/5b8096edab688669522cf0000df0518d944a4823). Keep upstream history, attribution, vendor notices and legacy modules. A baseline SHA or a dev/test lock is not a production version policy. The pilot follows a branch.

| Gate | Evidence and scope |
|---|---|
| Build / packaging | Upstream render tests 97, fork render tests 108, retained installer 11 per tree, ownership/surface guards 14, config 10 including independent schema validation in the peer setup. Typecheck, build, pack, clean tarball, production native PNG and benchmark checked on macOS arm64. The legacy installer tests do not install this fork into a user's Pi. |
| Ownership / UI | On Pi 1.8.0, native-only, upstream, fork, competing registration order, duplicate fork and displaced wrapper cases were checked. Unsupported capabilities yield to native text; regular mode is not assumed to have fullscreen selection support. Tests also exercised configuration precedence, reload, resizing and cached layouts. |
| Model isolation | Synthetic history and localhost mock provider only. The recorded RPC and fullscreen PTY matrix had 48 candidate-comparison requests over two tool environments. C must equal A for the **entire parsed request**; the original B remains a positive control on specifically marked input. No real provider or account tested. [Protocol](model-isolation.md). |
| Visual pilot | The reported macOS checks covered attachment of one fork, theme and preference sources, line numbers, logical row rules, math and host-transformed colored Mermaid with fork fallback off. A protocol capability is not proof of correct image placement everywhere. The manual review was a local-path install, not a hosted Git test. [Repeatable lab](p5-visual.md). |
| Distribution | The local gate uses a real Pi checkout, a local Git transport and a frozen rollback registry. The separate [hosted gate](p6-deployment.md) requires an anonymous GitHub install and two observed remote SHAs; a local pass cannot substitute for it. Keep evidence scoped to the revision that was tested. |
| Not a stable release | Windows hardware and remaining real system clipboard/image interactions still require independent acceptance. Publishing a pilot ref does not activate it on any device or authorize a shared rollout. |

## Repeat the baseline on macOS

Requires Git, mise with the Pi CLI, Node/npm, Python 3 and macOS seatbelt. Run from the development checkout:

```sh
BODY_CANDIDATE_REF=HEAD BASELINE_PUBLIC_CACHE="$CACHE" \
  bash test/baseline/replay-macos.sh --peer-snapshot "$SNAPSHOT"
```

`CACHE` is a previous disposable lab's **public npm artifact cache**, not a personal npm directory. Without it, preparing cold dependencies can require public registry access. `SNAPSHOT` is a separately supplied, reviewed directory with four ordinary files: a public-registry peer `package.json` and v3 `package-lock.json`, `zentui.json` and `theme.json`. Never supply an agent directory. The test theme has its own portable `name`; no personal theme, config, credentials, logs or session data are distributed. Omitting the snapshot tests only the core environment, and is not a four-companion pass.

The driver exports committed Git trees to scratch directories. Runtime suites are network-denied, except for the explicit loopback transport in the model tests. Evidence stays in the reported scratch directory. A missing dependency, absent renderer command or unknown source is not a passing compatibility test. In particular, verify the actual checkout SHA: an offline Pi update can exit successfully without moving it.

Upstream or host upgrades require repeating the old control and the new candidate, checking licenses and capability probes, and separately recording actual platform results. Do not convert a macOS PTY result into a Windows or physical-display claim.
