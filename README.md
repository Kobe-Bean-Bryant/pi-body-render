# pi-body-render

Pi 交互界面的**助手普通正文**渲染项目，基于 [pi-better-render](https://github.com/JeffeyChou/pi-better-render) 的完整 Git 历史。保留流式 Markdown、代码、表格和公式的成熟实现；将来由 Pi 自己安装 Git 包，dotfiles 只声明来源及个人偏好。

**状态：本地基线，尚未发布，不要装进日常 Pi。** 当前包名、版本、扩展入口、命令和运行时代码仍是原版 `pi-better-render@0.6.0`。没有 Fork 专属命令、JSON 读取器或默认行号；原版仍有请求前的 Context Hook。不要同时加载这个 checkout 与正式原版。

| 想了解什么 | 权威位置 |
|---|---|
| 显示边界、宿主兼容层 | [架构](docs/architecture.md) |
| 持久化 JSON、优先级及迁移设计 | [配置契约](docs/configuration.md)（尚未实现） |
| 上游版本锚点、测试结果、P0–P6、双平台放行条件 | [兼容与发布](docs/compatibility-and-release.md) |
| 模拟 Provider 的 A/B 对照，未来的 C 门槛 | [模型隔离](docs/model-isolation.md) |
| 给维护者与代理的操作边界 | [AGENTS.md](AGENTS.md) |

**复验基线（macOS）：** 在本仓执行 `bash test/baseline/replay-macos.sh`。它从记录的 Git 提交导出临时副本，安装测试依赖、运行原版测试与隔离的传输/PTY 测试；冷缓存需要访问 npm registry。不会启动你的正式会话或安装 Pi 包。完整同伴插件组合的用法见兼容文档。

上游基线：[`v0.6.0 / 5b8096e`](https://github.com/JeffeyChou/pi-better-render/tree/5b8096edab688669522cf0000df0518d944a4823)；原版使用说明随时可用 `git show v0.6.0:README.md` 查看。上游 MIT 版权与第三方资源许可均保留。这个测试锚点不是生产版本锁。
