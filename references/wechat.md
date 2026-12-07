# 微信收件与关机直投 Board

本章供选择了云端接收的用户执行。参照 [微信插件协议](https://github.com/Tencent/openclaw-weixin/blob/main/docs/protocol_zh_CN.md) 与 [Cloudflare CLI 文档](https://developers.cloudflare.com/cf/get-started/)。这是独立实现。插件、地区、账号权限与免费额度以本人实际界面和测试为准。

## 1　先核对能不能用

1. 在手机微信的设置、插件里查找微信 ClawBot。没有入口时检查官方支持与版本，不代扫、不读取聊天数据库、不复制其他人的会话。已有机器人先记录恢复方式。新服务完成独立验证后才按手机提示处理旧绑定。
2. 创建或登录 [Cloudflare](https://dash.cloudflare.com/) 账号，选择目标账户。确认可以使用 Workers、workers.dev 和 SQLite Durable Objects。检查 [当前免费额度](https://developers.cloudflare.com/durable-objects/platform/pricing/) 和其他服务的使用量。不自动开通付费计划、R2 或购买域名。没有权限就停在本地同步阶段。
3. 接收器会处理本人投递的明文并通过独立用户级 Board 授权上传。独立授权仍可能覆盖该身份可访问的其他库，优先选择限制在目标库的受信任身份。查看授权范围并取得同意后再部署。严禁复制本机常用凭据充当第二份授权。
4. 进入前章生成的工作副本。不要在技能仓库或笔记正文下操作，不能提交工具目录。

```powershell
$Receiver=Join-Path $Work 'receiver'
Set-Location -LiteralPath $Receiver
npm.cmd ci
$Cf=Join-Path $Receiver 'node_modules/.bin/cf.cmd'
& $Cf --version
& $Cf auth login
& $Cf auth whoami
& $Cf accounts subscriptions get
& $Cf workers scripts list
```

浏览器由本人授权。若 Cloudflare CLI 版本变动，使用 `cf cli search` 按动作查当前命令。对照目标账户、已有 Worker 名和订阅。不要覆盖同名服务。已有订阅或无法核实免费边界时部署脚本会拒绝，先查清计费状况。

## 2　为云端单独授权 Board

先确认常用 Board 登录已生效，常用设置保存在用户目录下的 `.board-cli/config.json`。下面只设置当前 PowerShell 的临时环境变量，再次登录生成独立授权。若 CLI 忽略隔离路径、文件没生成、账号不符或两份授权相同，立即停下。不要把文件内容发给 AI。

```powershell
$Login=Join-Path $Receiver '.private/cloud-auth'
$PriorHome=$env:BOARD_CLI_HOME
$PriorFile=$env:BOARD_CONFIG_PATH
try {
  $env:BOARD_CLI_HOME=$Login
  $env:BOARD_CONFIG_PATH=Join-Path $Login 'config.json'
  & $Cli login
  if ($LASTEXITCODE -ne 0 -or !(Test-Path $env:BOARD_CONFIG_PATH)) { throw '未完成独立登录' }
  & $Cli ls -b $Board --json | Out-Null
  if ($LASTEXITCODE -ne 0) { throw '云端身份无法读取该库' }
} finally {
  $env:BOARD_CLI_HOME=$PriorHome
  $env:BOARD_CONFIG_PATH=$PriorFile
}
& $Cli ls -b $Board --json | Out-Null
```

确认本机原登录仍可用。只有目标库的实际读写验证能证明权限，能列出库不代表可以上传文件。部署脚本使用 Windows DPAPI 保存本地密钥，验证加密回读后清理本次独立登录临时文件。不要在两个目录间手动复制令牌。若中断，先保护该临时文件。

## 3　构建和部署

```powershell
npm.cmd run build
& $Py -B -X utf8 local/secure.py --dry-run
```

预演会生成本机密钥与本地构建产物。确认输出列出正确的 Worker 名、SQLite 对象、定时唤醒和隐去值的绑定，且没有真实发布。获得云端部署授权后执行一次。

```powershell
& $Py -B -X utf8 local/secure.py --deploy
$URL=Read-Host '粘贴刚部署返回的完整 HTTPS workers.dev 地址，结尾不要加 /'
& $Py $Start endpoint --home $Work --url $URL
& $Py $Start endpoint --home $Work --url $URL --apply
& $Py -B -m local.client status
& $Py -B -m local.client selftest
```

仅接受这次部署输出的地址。配置工具不会验证云账户所有权，用户必须自行核对，错误地址可能泄露授权。初次应未绑定且加密自检通过。重新部署沿用工作区已有私钥，不能用新的空目录向原服务覆盖部署。新代码被分配流量后活动 Durable Object 可能延后更新，重复核对实际 revision。预览和自检不会证明微信可用。

## 4　本人扫码与第一条消息

```powershell
& $Py -B -m local.pair --window
```

二维码只在本机显示。本人使用自己的手机扫描并确认，如果提示验证码，在本机受保护的输入窗口操作。不要将二维码、截图和验证码贴入对话。过期就重新发起，提示已绑定时先检查当前服务。完成后运行 `& $Py -B -m local.client status`，核对 bound 为真、paused 为假、轮询持续推进且没有未解决错误。

向专用助手发一条不含隐私的测试文字，查看微信回执与 Board「微信原件」。再次发送相同内容，核对是否复用原记录。再发普通链接和小文件。逐项核对编号、资源 ID、文件大小和内容。链接测试不代表视频已下载。电脑休眠时再发一条，手机直接查看 Board，醒来后执行下列命令。

```powershell
& $Py -B -m local.sync
& $Py -B -m local.sync
```

检查资料目录下的当日日页和附件，第二遍应无重复。看本机工具目录下 `receiver/.private/last-sync.json` 的错误统计。云端暂存只在本机解密、逐份核对本地与 Board 文件并出具回执后释放。没有拿到原始字节就暂不归档。发布程序以实际验证结果为准，不保证所有微信客户端、卡片、网络和大文件均可用。

## 5　失败怎么办

- 未收到消息时查插件、扫码状态、最近轮询和错误。微信授权失效由本人重新验证，不能让 AI 登录手机。
- Board 拒绝时分别检查两份授权、目标库、目录、写权限与容量。创建请求超时时先按来源和文件指纹核查是否已经成功，不能直接再创建。严禁在终端输出 token。
- 服务器不能访问微信或受限时保留本地工作区。可用手机手动写入 Board，或考虑用户自行管理的常开设备。Notion 可做备用收集入口，但还需要单独授权、导入和附件能力测试，不能代替在线接收器。
- 需要暂停或撤销时先查看未取回数量，恢复方法见 [日常操作](operations.md)。停用任务与删除资料是不同操作。
