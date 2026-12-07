# 从第一台电脑开始

## 1　盘点账号、权限和目录

准备一台由本人控制的 Windows 电脑，使用普通用户权限。先问是否已有 Obsidian 库或 Board 资料，有则先备份。列出下面五项，用户不确定时给出候选，不能把样例当作真实值。

| 选择 | 怎么决定 |
| --- | --- |
| 工作资料目录 | 让用户选择磁盘和空文件夹。正文、原件、附件、本地索引与版本都在这里，中文和空格可以用 |
| 工具目录 | 另选私有空目录，放代码、配置、加密材料和回执。不能放进资料目录、技能仓库或公开云盘 |
| 目标 Board | 列出有权限的库，按名称、所有者、角色、实际 ID 核实。选择已存在的或新建私有库 |
| 微信 | 是否需要关机投递。只有这一项依赖微信插件、Cloudflare 账号和第二份 Board 登录授权 |
| AI | 选择支持读取本地文件和命令或 MCP 的受信任客户端。远程模型可能收到搜索结果，先确认能否发送这些内容 |

技能目录下的代码是模板。下面命令从包含 `SKILL.md` 的目录启动。PowerShell 变量在新窗口需要恢复。所有命令里的 ID 都应来自自己的登录结果。

```powershell
$Skill = (Get-Location).Path
$Work = Read-Host '工具目录的绝对路径（空目录）'
$Vault = Read-Host '资料目录的绝对路径（空目录）'
$env:PYTHONUTF8='1'
Get-Command python,board,node,npm.cmd -ErrorAction SilentlyContinue
python --version
```

下载 [Python](https://www.python.org/downloads/windows/) 并使用 64 位 Python 3.11 至 3.13。示例用 Python 3.13。需要微信时再装 [Node.js](https://nodejs.org/en/download)，建议使用符合包内 engines 声明的 22.18 或更高版本。下载 [Obsidian](https://obsidian.md/download)，稍后选择“打开本地仓库”，指向准备好的资料目录。Obsidian 本地使用无须另外配置收费同步。已有库请保留原处，用新的空目录演练。现有同名页不自动合并。

推荐在仓库和上述两目录外创建 Python 虚拟环境。不要激活陌生环境。要使用向量搜索、同步后的自动索引和微信接收器，应安装以下依赖。仅在用户允许安装后执行。

```powershell
$EnvDir = Read-Host '本机 Python 独立环境目录（不能与工具和资料目录重叠）'
python -m venv "$EnvDir"
$Py = Join-Path $EnvDir 'Scripts/python.exe'
& $Py -m pip install numpy tokenizers onnxruntime cryptography
& $Py -c "import sqlite3,numpy,tokenizers,onnxruntime,cryptography;print('ready')"
```

## 2　登录 Board，选择库或新建

1. 用浏览器访问 [Board](https://board.antdigital.com)。没有账号时按官网当前提供的注册、验证或开通流程操作。有多个身份时切换到资料应归属的工作区。确认有编辑权限。若入口只向特定账号开放，先解决服务可用性。
2. 在 Board 官方客户端或帮助中心找到 Board CLI 安装入口，使用该平台给出的 Windows 安装方式，重新打开 PowerShell。不要运行来历不明的安装脚本。验证下列命令，若当前安装不支持相应子命令，先按本机帮助调整，不猜参数。
3. 需要浏览器登录时让用户本人确认。认证失败时重试该服务的登录。不要把登录配置、凭据、截图或用户列表粘到仓库或公开日志。

```powershell
board --version
board login
board ls --json
$Cli = Join-Path $env:USERPROFILE '.board-cli/bin/board.exe'
Test-Path -LiteralPath $Cli
```

最后一条应返回 True。安装位置不同就把 `$Cli` 改为真实的 board.exe 绝对路径。**已有目标库跳过创建**。希望创建空库时，用户确认名字和私有可见性后执行一次，或在 Board 网页新建私有库。创建命令失败先刷新列表，不重复点击。

```powershell
$Name = Read-Host '新库名称'
board create-board --name "$Name" --public false --json
board ls --json
```

选择要使用的真实 ID，检查详情和当前目录。用 `ls -b` 的真实 boardId 排除关联库，资料使用资源的 id，不用 entityId。

```powershell
$Board = Read-Host '目标 Board ID'
board get-board -b $Board --json
board ls -b $Board --json
```

## 3　建立收件和归档区

推荐统一在「资料流转」下管理。需要四个不同的目录。微信原件存原话和文件，待整理存分析稿，归档存完成的原件，归档下的分析稿存过程稿。正式知识另放「Wiki」。已有相同用途目录时复用，允许用户采用其他名称。仅对确实缺少并获准新建的目录执行对应行。

```powershell
board mkdir -b $Board -p '资料流转/微信原件' --json
board mkdir -b $Board -p '资料流转/待整理' --json
board mkdir -b $Board -p '资料流转/归档/分析稿' --json
board mkdir -b $Board -p 'Wiki' --json
board ls -b $Board --json
```

在 folders 中核对 name、id、parentId。不要把根目录 ID 当作原件 ID。录入自己的编号和不含个人信息的唯一 Worker 名。即使暂时不部署也可生成一个预留名称，此时不会在 Cloudflare 创建资源。

```powershell
$Orig=Read-Host '微信原件目录 ID'
$Inbox=Read-Host '待整理目录 ID'
$Archive=Read-Host '归档目录 ID'
$Drafts=Read-Host '归档下分析稿目录 ID'
$Worker='notes-'+[guid]::NewGuid().ToString('N').Substring(0,12)
$Start=Join-Path $Skill 'scripts/start.py'
$Setup=@('prepare','--home',$Work,'--vault',$Vault,'--cli',$Cli,'--board',$Board,'--originals',$Orig,'--inbox',$Inbox,'--archive',$Archive,'--drafts',$Drafts,'--worker',$Worker)
& $Py $Start @Setup
```

逐项核对预览，确认目录空且互不嵌套，再执行以下两行。第二行只读列出目录。核对语义和父级，返回错误就不要部署。

```powershell
& $Py $Start @Setup --apply
& $Py $Start verify --home $Work
```

重新打开 PowerShell 时先把 `$Py`、`$Skill`、`$Start` 和 `$Work` 设回实际路径，再从 `Get-Content -LiteralPath (Join-Path $Work 'settings.json') -Raw -Encoding UTF8 | ConvertFrom-Json` 取回其余设置。不要重新运行 prepare。现在用 Obsidian 打开 `$Vault`，能看到首页、Wiki 索引、维护说明和收件箱。

## 4　先接一页，验收后再扩展

在目标 Board 里选择允许双向维护的普通 Markdown 主题。新库没有正文时，获准后可执行这条命令创建首个无隐私样例。已有库可以选择未配对的主题，先不改原页。

```powershell
board create-craft -b $Board --folder 'Wiki' --title '[本地] 连接练习' --content "# 连接练习`n`n这是一条可公开的演练记录。" --json
board ls -b $Board --json
$Id=Read-Host '正式页的资源 ID'
$Title=Read-Host '清单里的完整标题'
$Rel=Read-Host '本地路径，例如 Wiki/连接练习.md'
$Bind=@('bind','--home',$Work,'--id',$Id,'--title',$Title,'--path',$Rel)
& $Py $Start @Bind
$Sha=Read-Host '刚才预览的 SHA-256'
& $Py $Start @Bind --sha $Sha --apply
$KB=Join-Path $Work 'engine/kb.py'
& $Py -I -B -X utf8 $KB read $Id --live
& $Py -I -B -X utf8 $KB sync
```

先看正文和出处，确认对照的确是同一主题。绑定只从 Board 创建新本地页或采用字节完全相同的已有页，不覆盖不同的本地内容。复杂富文本、连接器、附件和原件不直接绑定。将新主题链接加入本地 Wiki 索引，后续逐页登记。只有已绑定页进入检索和双向同步。不要自动登记整库。
