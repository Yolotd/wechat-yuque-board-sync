# macOS 接入路线 · 暂未测试

[中文](macos.md) · [English](macos.en.md) · [返回首页](../README.md)

**状态为路线规划。Apple Silicon 与 Intel Mac 均暂未测试。** 当前初始化、凭据保护、微信取回和定时任务含有 Windows 专用实现。本文列出适配和验收顺序，不能据此宣称已有可运行的 Mac 安装包。

## 目标和边界

保留同一套资料流程，微信云端接收器向 Board 投递，Mac 取回到本地 Obsidian，受信任的 AI 阅读并生成分析稿，Board 定期整理归档。只同步正式页的用户可以先验证本地与 Board，微信接入作为后续阶段。

Cloudflare Worker 的运行位置不受电脑系统影响。Mac 上仍需验证部署工具、独立授权、本地密钥和文件取回。关机时只有已部署并获授权的云端接收器继续工作。本地任务要等 Mac 可用。

## 当前代码需要适配的部分

| 当前实现 | Mac 路线 | 完成条件 |
| --- | --- | --- |
| `scripts/start.py` 默认查找 `board.exe` | 检查官方是否提供匹配处理器的 Board CLI，用实际 `board` 路径替代默认值 | 本人登录并能列出、读取目标库，写入权限另验 |
| `local/secure.py` 使用 Windows DPAPI | 实现 macOS Keychain 凭据存储，保留现有读写接口 | 凭据往返一致，重启可读，锁屏与拒绝访问能明确报错 |
| `local/sync.py` 使用 `msvcrt.locking` | 使用 `fcntl.flock` 实现同等互斥和释放行为 | 两进程争用不会重复写入，中断后能恢复 |
| `local/pair.py` 调用 `os.startfile` | 以参数数组调用系统 `open`，二维码留在私有临时位置 | 本人可扫码，过期与退出会正确清理 |
| `local/secure.py` 查找 `cf.cmd` | 找到同一工作区安装的 `cf` 可执行文件 | 依赖锁一致，构建与预演正常，未误用其他账号 |
| `scripts/windows-tasks.ps1` | 增加用户级 `launchd` LaunchAgent 配置 | 登录与间隔触发可核对，无并发重复任务 |
| 本地向量运行环境 | 核对 Python、ONNX Runtime、分词器与处理器架构 | 搜索返回正确页与行号，增量索引复跑无重复 |
| MCP 启动路径 | 使用虚拟环境中 Python 的绝对路径与参数数组 | 桌面客户端重启后可列工具、读取和搜索 |

正式页引擎中的本地写锁已有 POSIX 分支，但它不能证明整条 Mac 链路可用。微信取回程序的锁仍需单独适配。不要把 Windows 的加密文件复制到 Mac 后期待直接解密，也不要把密钥写进 shell 参数、LaunchAgent 文件或仓库。

## 阶段一 · 环境和只读验证

1. 确认处理器为 Apple Silicon 或 Intel，并记录测试所用的软件版本。只把不含设备身份的兼容性结论写入公开反馈。
2. 从 [Obsidian 官方下载页](https://obsidian.md/download)、Python 和 Node.js 官方渠道选择匹配的发行版。创建独立 Python 环境，核对二进制架构，避免混用原生与转译环境。
3. 从 Board 当前官方入口核对 macOS CLI 的分发与使用说明。若没有可验证的 Mac CLI，先记录阻塞，保留 Board 网页入口。本文不提供猜测的安装命令。
4. 本人登录 Board，选定目标库或新建私有练习库。列出真实 ID、角色和目录，先只读。
5. 选择彼此独立的空资料目录与工具目录。验证中文、空格路径及文件权限。代码仓库、配置目录和笔记目录分别保存。

本阶段通过后才能开始写入演练。

## 阶段二 · 一篇正式页的手动往返

1. 先补齐路径和初始化适配，用合成笔记建立一对已授权的 Markdown 页面。
2. 预览从 Board 取回的内容，核对完整正文和目标 ID。
3. 本地改一个测试段落，预览并同步，重新从 Board 读取核对。
4. 云端改另一个段落，拉回并核对。两端同时改时验证冲突留两版。
5. 实测文件锁、备份、原子替换、大小写差异、Unicode 文件名和重复执行。每项都保留明确结果。

## 阶段三 · 检索与 AI 接入

先用关键词搜索，再验证向量模型下载、指纹、索引增量和第二次运行无新增嵌入。把本地 MCP 条目合并进所选客户端的真实配置格式，先运行只读工具，再验证用户授权范围内的编辑预览。客户端只能读文件时，不能报告已执行同步。

## 阶段四 · 微信和云端接收

在 Mac 上完成 Keychain、取回锁、扫码窗口和部署工具适配后再进行。本人授权独立的 Board 身份，检查权限与云端额度。先构建和预演，随后按授权部署。二维码由本人扫描。

逐项验证文字、链接、图片、带留言附件、纯附件、重复投递、60 秒分组与「下一条」。以实际收到的原件进行回读与 SHA-256 核对。大文件与分享卡片另测，不能用链接测试代替视频测试。最后验证 Mac 休眠期间投递，唤醒后补齐且不重复。

## 阶段五 · 定时整理

使用用户级 LaunchAgent。配置中采用绝对路径和参数数组，设置工作目录，日志保存在本人私有工具目录并做轮转。登录触发、间隔运行和 AI 每日分析分别核对。任务不能把凭据写入 plist，也不应靠交互式 shell 的 PATH 或别名寻找工具。

先手动运行成功，再启用自动任务。核对 `launchd` 的退出状态、Keychain 访问、无网和睡眠恢复。正常关机时 Mac 不会执行本地任务，错过时间的补跑策略应实测并写明。

Board 的定时任务独立设置，仍从云端规则、索引与收件目录读取。可参照[任务正文](board-task.md)。默认时间只是示例，应采用使用者选择的时区。

## 验收后怎样更新状态

| 验收范围 | 当前状态 |
| --- | --- |
| Apple Silicon 环境与官方 Board CLI | 暂未测试 |
| Intel 环境与官方 Board CLI | 暂未测试 |
| Keychain、文件锁和进程中断恢复 | 暂未实现完整适配，暂未测试 |
| 正式页双向同步、冲突和回退 | Mac 暂未测试 |
| 图片、文件、视频与重复投递 | Mac 暂未测试 |
| 本地搜索与真实 MCP 客户端 | Mac 暂未测试 |
| LaunchAgent、睡眠和断网恢复 | 暂未实现完整适配，暂未测试 |

只有在相应架构的真实 Mac 完成验证后，才把该项改成通过。记录系统主版本、处理器架构、工具版本、测试场景、失败项及恢复方式即可，不采集序列号、电脑名或私人目录。

## 规划依据

- [Apple Keychain Services](https://developer.apple.com/documentation/security/keychain-services) 提供凭据安全存储机制。本文建议用其替代本机 Windows 专用的保护层。
- [Apple Launch Daemons and Agents](https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPSystemStartup/Chapters/CreatingLaunchdJobs.html) 说明用户级代理和属性列表配置。
- [Python fcntl](https://docs.python.org/3.13/library/fcntl.html) 提供 POSIX 文件锁接口。

这些官方组件的存在只支持适配方向。完整程序仍需实现和实机验收。
