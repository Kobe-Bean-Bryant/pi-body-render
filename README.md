# pi-body-render

Pi 交互界面的**助手普通正文**渲染项目，基于 [pi-better-render](https://github.com/JeffeyChou/pi-better-render) 的完整 Git 历史。保留流式 Markdown、代码、表格和公式的成熟实现；将来由 Pi 自己安装 Git 包，dotfiles 只声明来源及个人偏好。

**状态：macOS 完整预览已获用户基本认可，进入本地分发验证；未发布、未部署。** 私有清单 `pi-body-render@0.1.0-p4.0` 只导出 `src/pi/body-render.ts`。正式 Pi 继续用原版；仓库保留的上游 Claude 模块与安装器不是 Fork 的安装入口。源自 Jiefeng Zhou 的原版实现，许可证保持原样。

- 隔离 TUI：`/body-render doctor` 查看宿主、来源和所有权；`status` 同样可读，`on/off` 申请/释放正文适配。保留 `lines`、`mermaid`、`math:streaming|final|off`、`clear-cache`。行号默认开启；`config` 查看逐字段来源，`lines on/off/reset` 临时覆盖/恢复下层值，不写持久文件。
- 表格默认在逻辑数据行之间加线；`/body-render rows none` 临时恢复 P1 的无行间线布局，`rows reset` 恢复下层配置。留白和颜色可引用 Pi 主题角色；窄屏仍是卡片。
- Mermaid 先经过原生转换。诊断报告最近一次观察到的路径，不把宿主转换器叫作某个引擎；原生 off / 流式中的 final 不走 Fork 兜底。关闭 fallback 不会关掉原生图。
- 发现原版、重复声明、陌生包装或缺少预期的正文槽位时让位。见 [实际探测与退化](docs/architecture.md)。
- **P0.5：不再注册 Context Hook。** macOS Pi 1.8.0 的合成 RPC 及实际全屏 PTY / loopback 请求中，普通与带图像标记的 C 均等于 A；保留原版 B 作为阳性对照。这不是所有终端/Provider 的保证。

| 想了解什么 | 权威位置 |
|---|---|
| 显示边界、宿主兼容层 | [架构](docs/architecture.md) |
| 持久化 JSON、优先级及迁移设计 | [v1 配置契约与实例](docs/configuration.md) |
| 上游版本锚点、测试结果、P0–P6、双平台放行条件 | [兼容与发布](docs/compatibility-and-release.md) |
| 模拟 Provider 的 A/B/C 对照及 C=A 门槛 | [模型隔离](docs/model-isolation.md) |
| 给维护者与代理的操作边界 | [AGENTS.md](AGENTS.md) |

**P5 完整使用验收：** 在常用终端运行 `node test/p5/visual.mjs --public-cache "$BASELINE_PUBLIC_CACHE" --snapshot "$SNAPSHOT"`。加载当前主题、Zentui、FFF、Web、Preview 和 Codemode，排除原版；输入 REPLAY 从本地模拟传输流式重放同一份校样。见 [Mac/Windows 操作、真实剪贴板与判据](docs/p5-visual.md) 和 [P6 部署/回退清单（未执行）](docs/p6-deployment.md)。

**P4 最小对照体验（macOS，不安装到 Pi，不加载同伴）：** 在开发仓执行下行，把参数换成之前隔离实验的热 npm 缓存。它导出当前已提交 HEAD，只在一个新的临时目录离线装生产依赖、回放合成正文，未读取正式 Pi 配置/会话。可看窄屏、代码、表格、公式与 Mermaid，用 `/body-render status`、`/body-render doctor` 或 `/body-render config` 查看状态；空输入框按 Ctrl+D 退出，临时目录随之清理。不需要登录，不要发送 prompt；不加载 Zentui，不测试同伴的所有权。

```sh
python3 -B test/baseline/visual-macos.py --public-cache "$BASELINE_PUBLIC_CACHE"
```

**复验开发候选（macOS）：** `BODY_CANDIDATE_REF=HEAD BASELINE_PUBLIC_CACHE=<实验缓存> bash test/baseline/replay-macos.sh --peer-snapshot <四文件快照>`；[环境、范围与离线前提](docs/compatibility-and-release.md)。

**复验基线（macOS）：** 在本仓执行 `bash test/baseline/replay-macos.sh`。它从记录的 Git 提交导出临时副本，安装测试依赖、运行原版测试与隔离的传输/PTY 测试；冷缓存需要访问 npm registry。不会启动你的正式会话或安装 Pi 包。完整同伴插件组合的用法见兼容文档。

上游基线：[`v0.6.0 / 5b8096e`](https://github.com/JeffeyChou/pi-better-render/tree/5b8096edab688669522cf0000df0518d944a4823)；原版使用说明随时可用 `git show v0.6.0:README.md` 查看。上游 MIT 版权与第三方资源许可均保留。这个测试锚点不是生产版本锁。
