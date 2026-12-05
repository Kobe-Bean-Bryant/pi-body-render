# pi-body-render：开发与维护约束

先读 README、docs/architecture.md；改配置、适配、模型隔离时分别读对应的契约与测试说明。这是**开发 checkout**，不是用户的 Pi 安装副本，也不是 dotfiles 仓库。

1. **维护主线与门槛。** 从 origin/mac-pilot 的公开历史开发，试用分支不是稳定版。P5 的公开验收范围见 docs/p5-visual.md，P6 的 Git Package 放行实验见 docs/p6-deployment.md。保持 Schema v1 向后兼容；请求隔离失败、需要扩大私有宿主适配或引入重大依赖时先停。不得放宽 C=A。Windows 实机、剩余物理交互及共享部署须分别放行。
2. **只接助手正文。** 不接用户消息、Thinking、工具及其结果、编辑器、状态栏或独立预览；不新增模型工具、Prompt、Skill、消息注入、会话条目、请求 hook 或真实 Provider 集成。本文只约束仓库开发，不作为 Pi 资源导出或部署为全局指令。
3. **保留历史与许可。** upstream 指向原作者；上游变更单独评估。保留 LICENSE、vendor 许可及来源；不手改生成 bundle，不为通过测试删除断言，不顺手移除 Claude Code 模块。不得向 upstream 推送。
4. **宿主接口有成本。** 优先公开接口；必须依赖私有组件、终端写帧或选区时，将适配集中、可探测、可撤销；陌生形状/冲突时让位。只撤销仍由自己拥有的包装。原版与 Fork 不得同时接管正文。
5. **持久配置只有 JSON。** 不在命令、启动、reload、迁移中静默写回个人偏好；不改正式 Pi settings、Zentui、Theme、shell、dotfiles 或正式安装目录。不用版本锁替代兼容维护。
6. **隔离是发布门槛。** 未完成对照与评审，不得删改原版 Context Hook 或宣称纯显示。回归用合成数据、模拟传输和专用临时 HOME/agent-dir/cwd；不读真实会话、认证、SSH、账号配置，不调用真实模型。无插件对照必须真正未加载该插件，而非切到 off。
7. **验证与可复现。** 先重现基线，再改行为。报告命令、提交、宿主版本、原始错误、跳过项及因果证据；Mac/Windows 分列。测试锁/基线 SHA 只为追溯。禁止把 node_modules、原机器的配置、日志、缓存、会话或凭据加入版本管理。
8. **公开历史。** 自研提交的 author 和 committer 使用维护者的 GitHub noreply 邮箱；检查提交说明、签名和 co-author 等元数据。不得提交个人机器配置、实际 doctor 回执、会话、临时实验路径、缓存、日志或私人分支/SHA 对照表。个人偏好由外部 dotfiles 或本机管理，不锁 Pi 或插件生产版本。发布前按 [维护规范](docs/maintenance.md) 审查整段可达历史，不能只扫 HEAD。
9. **协作。** 不覆盖其他 agent 的修改，不对他人工作区 reset/clean/stash。除非用户另外授权，不建分支、commit、push、发布、创建远程或运行 chezmoi apply。已有同名文件或目录先检查；不从 node_modules 复制源码当作上游。
