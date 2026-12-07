<p align="center">
  <img src="docs/images/cover.png" width="100%" alt="微信 × 语雀 Board 知识库同步">
</p>

<p align="center"><strong>中文</strong> · <a href="README.en.md">English</a></p>

<p align="center">
  <strong>微信随手发，回到电脑就能查。</strong>
</p>

<p align="center">
  <a href="#快速开始"><strong>快速开始</strong></a> · <a href="references/wechat.md">微信接入</a> · <a href="#定时整理">定时整理</a> · <a href="#支持项目">支持</a>
</p>

把文字、链接、图片、视频或文件发给专用的微信 ClawBot。配好云端接收器后，电脑关机也能收进 [Board](https://board.antdigital.com)。电脑上线后，原件同步到 Obsidian，你可以用自己习惯的 AI 阅读、归纳和检索。

**只想同步笔记？** 可以跳过微信和 Cloudflare，先把一篇 Board 正式页与本地 Markdown 笔记配对。

## 一句话和一张照片

先发一句「周六看日出，记得带脚架」，23 秒后补发照片。看下面的示意图，两份原件都能用同一个编号找到。

<picture>
  <source media="(max-width: 600px)" srcset="docs/images/collection-mobile.svg">
  <img src="docs/images/collection.svg" width="100%" alt="相隔 23 秒发出文字和照片。Board 显示微信记录#1 和微信记录#1 · 续2 · 图片1.jpg，整理时按同一组读取。">
</picture>

- **连续发送**　相邻消息间隔不超过 60 秒就共用编号。想立刻换个主题，单独发 `下一条`。
- **只发附件**　只存原文件，有留言才另存文字。接收器从 Board 回读核验后，再给微信发回执。
- **重复发送**　识别出相同内容时沿用原记录。归档后即使编号相同，也能凭来源和文件指纹区分。

## 快速开始

准备 **Windows 10 / 11**、Python 3.11–3.13 和 Board CLI。请先确认你能使用 [Board](https://board.antdigital.com)，它与普通语雀文档的接口不同。

**Mac 用户**　请先看 [macOS 路线 · 暂未测试](references/macos.md)。Apple Silicon 与 Intel 都需要完成凭据、文件锁和定时任务适配，当前 Windows 命令不能直接照搬。

**1. 下载整个仓库。** 点 GitHub 的 **Code → Download ZIP** 并解压，或在 PowerShell 里运行下面两行。

```powershell
git clone https://github.com/Yolotd/wechat-yuque-board-sync.git
cd wechat-yuque-board-sync
```

**2. 选好资料放在哪里。** 让能读本地文件、运行命令的 AI 打开 [SKILL.md](SKILL.md)，把下面这段发给它。想自己操作，可直接照着 [首次设置](references/start.md) 登录、选库或新建私有库。

> 请按 SKILL.md 带我从零接入。先检查环境，让我选择 Board 知识库、资料目录和独立的工具目录。先预览一篇测试页的配对结果，不改已有笔记，不部署云端服务。需要登录或扫码时由我本人操作。

**3. 先跑通一篇笔记。** 在两个互不嵌套的空目录里演练。核对 Board 正文、本地文件和同步预览，再按需开启下面的功能。

| 想做什么 | 跟着哪份指南操作 |
| --- | --- |
| 关机也能收件 | [微信接入](references/wechat.md) · 准备 Node.js、Cloudflare 和独立的 Board 授权 |
| 搜索笔记或换个 AI | [本地检索与 MCP](references/automation.md) · 用中文向量和关键词搜索，按行号回看原文 |
| 验证首次同步 | [验收清单](references/checklist.md) · 检查消息、附件、两端正文和去重结果 |
| 排查同步冲突 | [日常维护与恢复](references/operations.md) · 保留两版，核对差异再继续 |

## 定时整理

下面是一轮整理示例，按北京时间排班。Windows、本地 AI 和 Board 需分别设置，时间可改。

<picture>
  <source media="(max-width: 600px)" srcset="docs/images/routine-mobile.svg">
  <img src="docs/images/routine.svg" width="100%" alt="云端随时接收微信投递。Windows 登录及每 15 分钟取回并同步。每天 18:30 本地 AI 生成分析稿，次日 09:30 Board 整理并核验归档。">
</picture>

**电脑上**　按 [本地任务指南](references/automation.md) 配置取回和双向同步。AI 读完同一组资料后，写一份带出处的分析稿，送到 Board 的「待整理」。

**Board 上**　把维护规则、主题索引和目录对应关系放在目标库，打开「定时任务」并粘贴 [任务正文](references/board-task.md)。Board 从这个库里找原件和分析稿，无法直接读取电脑磁盘。

**什么时候归档？** 正式页写入并回读，出处和原件都核对通过后，才移动原件与分析稿。打不开的链接、缺失的附件和有冲突的内容留待下次处理。

**编号什么时候重置？** 接收器查到原件和对应分析稿均已归档后，新记录从 `#1` 开始。原件和去重记录都会保留。

<details>
<summary><strong>使用前了解数据权限和服务限制</strong></summary>

- 只接收本人主动发给专用助手的消息，不读取微信聊天数据库。暂不收录语音。分享视频链接只保存收到的分享内容，视频原件需要直接发送文件。
- 云端直投需要自己部署 Worker。它能读取投递内容，独立的 Board 授权也可能覆盖该身份的其他库。先核对授权范围和服务额度，再决定是否启用。
- 本项目不提供公共机器人或第三方服务额度。附件上限、插件可用性和服务费用以各平台实际情况为准。凭据、登录二维码和个人笔记请留在自己的设备或已授权的服务里。

部署前请读 [数据与安全说明](SECURITY.md)。

</details>

<details>
<summary><strong>开发者本机离线测试</strong></summary>

在仓库根目录运行以下命令。测试使用合成资料和临时目录，覆盖初始化、拒绝覆盖、配对同步、取回、消息分组、附件与归档。真实账号仍需另做扫码和回读验收。

```powershell
python -B -m unittest discover -s tests
node --test assets/receiver/tests/flow.test.mjs
```

</details>

## 哪些信息会公开

开源包包含通用代码、技能、教程、依赖声明、合成测试和示意图。配置与知识内容在使用者自己的工作区保存。

| 信息 | 是否随本仓库公开 |
| --- | --- |
| 通用程序、操作指南、项目示意图 | 公开 |
| GitHub 仓库所有者和提交元数据 | 公开 |
| 真实姓名、头像、收款码、私人联系方式 | 不包含 |
| 设备编号、电脑名、真实个人路径 | 不包含 |
| 登录凭据、Cookie、Token、私钥、二维码 | 不包含 |
| 个人正文、附件、页面映射、运行日志与索引 | 不包含 |

配置时需要哪些信息、会经过哪些服务，以及提交前怎样检查，见 [中文隐私清单](SECURITY.md) / [English privacy guide](SECURITY.en.md)。

## 支持项目

如果它帮你少翻了几次聊天记录，欢迎点个 **Star**，让更多人找到这个工具。遇到不好用的地方，也欢迎 [提个 Issue](https://github.com/Yolotd/wechat-yuque-board-sync/issues)，告诉我卡在哪一步。记得隐去个人信息。

---

<sub>独立开源项目，与微信、语雀及 Board 无官方隶属关系。自编代码与文档采用 <a href="LICENSE">MIT 许可</a>，第三方软件、模型与商标遵循各自条款。</sub>
