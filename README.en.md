<p align="center">
  <img src="docs/images/cover.png" width="100%" alt="WeChat × Yuque Board knowledge-base sync">
</p>

<p align="center"><a href="README.md">中文</a> · <strong>English</strong></p>

<p align="center"><strong>Send it in WeChat. Find the original when you return to your notes.</strong></p>

<p align="center">
  <a href="#getting-started"><strong>Get started</strong></a> · <a href="#daily-workflow">Daily workflow</a> · <a href="references/macos.en.md">macOS roadmap</a> · <a href="SECURITY.en.md">Privacy</a>
</p>

Send text, links, images, videos or files to a dedicated WeChat ClawBot. Once you deploy and authorize the cloud receiver, it can deliver originals to [Board](https://board.antdigital.com) while your computer is off. When the computer is available, retrieve them into Obsidian and use your preferred AI to read, organize and search.

**Only need note synchronization?** Start by pairing one Board formal page with a local Markdown note. WeChat and Cloudflare are optional.

## A message and a photo

For example, send a reminder to bring a tripod for a sunrise trip, then send a photo 23 seconds later. Both originals share the same display number. The illustrations use synthetic Chinese examples.

<picture>
  <source media="(max-width: 600px)" srcset="docs/images/collection-mobile.svg">
  <img src="docs/images/collection.svg" width="100%" alt="A text and a photo sent 23 seconds apart appear as WeChat record #1 and its second part in Board. Both are read as one group.">
</picture>

- **Send several parts**　Messages at most 60 seconds apart share a number. Send the literal message `下一条` to start another group immediately.
- **Send only an attachment**　The receiver stores the file. It creates a separate text original when a caption is present. It reads back the Board original before sending a success receipt.
- **Send the same material again**　Recognized duplicates reuse the existing record. Source identities and hashes distinguish records even when display numbers are reused after archiving.

The first text original is titled `微信记录#1`. A later photo in the same group can be titled `微信记录#1 · 续2 · 图片1.jpg`. These Chinese filenames are the current program's naming convention.

## Getting started

Prepare **Windows 10 / 11**, Python 3.11–3.13 and Board CLI. Confirm that your account can use [Board](https://board.antdigital.com). Its API differs from ordinary Yuque documents.

**Using a Mac?** Read the [macOS roadmap · Untested](references/macos.en.md) first. Both Apple Silicon and Intel require credential, locking and scheduling adaptations. The Windows instructions cannot be applied unchanged.

**1. Download the complete repository.** Use GitHub's **Code → Download ZIP**, or run these commands in PowerShell.

```powershell
git clone https://github.com/Yolotd/wechat-yuque-board-sync.git
cd wechat-yuque-board-sync
```

**2. Choose your storage locations.** Ask an AI with local file and command access to open [SKILL.md](SKILL.md). You can use the following prompt.

> Follow SKILL.md and help me set this up from my current environment. Check prerequisites first. Let me select a Board library, a vault directory and a separate private tool directory. Preview a single test-page pairing before changing existing notes or deploying anything. I will complete login and QR confirmation myself.

For manual setup, use the [first-run guide](references/start.md), currently in Chinese. It covers registration or login, selecting or creating a library, choosing directories and pairing a test page.

**3. Verify one note first.** Use two separate empty directories for the initial exercise. Compare the Board text, local file and sync preview before adding other functions.

| Goal | Guide |
| --- | --- |
| Receive while the computer is off | [WeChat setup](references/wechat.md) · Node.js, Cloudflare and a separate Board authorization |
| Search notes or connect another AI | [Search and MCP](references/automation.md) · Chinese embeddings, keyword search and source line references |
| Check the first synchronization | [Acceptance checklist](references/checklist.md) · Messages, files, readbacks and deduplication |
| Resolve a sync conflict | [Operations and recovery](references/operations.md) · Preserve both versions and compare |

These operational guides and the agent skill are currently in Chinese. The English homepage, privacy guide and macOS roadmap describe their purpose and scope without implying translated or tested implementations.

## Daily workflow

The following schedule is an example in Asia/Shanghai time. Configure Windows, the selected AI and Board independently. You can choose different times.

<picture>
  <source media="(max-width: 600px)" srcset="docs/images/routine-mobile.svg">
  <img src="docs/images/routine.svg" width="100%" alt="The cloud receives material at any time. Windows retrieves and synchronizes at login and every 15 minutes. Local AI analyzes at 18:30. Board organizes and verifies the next day at 09:30.">
</picture>

**On the computer**　Use the [local automation guide](references/automation.md) to configure retrieval and paired-page synchronization. After reading a group's actual material, the selected AI sends one sourced analysis draft to Board's pending area.

**In Board**　Store maintenance rules, the topic index and folder mappings in the target library. Create or update its scheduled task using the [task prompt](references/board-task.md), currently in Chinese. Board reads cloud-hosted originals and drafts. It cannot directly read your computer's disk.

**Archiving**　Move originals and drafts after the formal page has been updated and read back, with sources and file integrity verified. Unreadable links, missing attachments and conflicts remain pending.

**Number reset**　When the receiver confirms that originals and their corresponding analysis drafts are archived, the next new record starts at `#1`. Originals and deduplication records remain available.

## What is published

| Information | Included in the public repository |
| --- | --- |
| Reusable source, skill, guides, dependency declarations and synthetic illustrations | Yes |
| GitHub repository ownership and commit metadata | Public platform metadata |
| Real names, personal avatars, payment codes and private contacts | No |
| Device identifiers, computer names and actual personal paths | No |
| Credentials, cookies, tokens, private keys and login QR codes | No |
| Personal notes, attachments, live page mappings, runtime logs and indexes | No |

Read the [English privacy guide](SECURITY.en.md) or [中文隐私清单](SECURITY.md) for runtime information requirements, data destinations and pre-publication checks.

<details>
<summary><strong>Service access and limits</strong></summary>

- The receiver processes material deliberately sent by its owner. It does not read local WeChat chat databases. Voice is not currently collected.
- A shared video link preserves the received sharing content. Send the actual file to submit the video original.
- Cloud delivery requires your own Worker. It can access plaintext during processing. The separate Board identity may have access to other libraries, so review its permissions.
- This project supplies no hosted bot or third-party service quota. Platform availability, limits and costs need verification with your own account.

</details>

<details>
<summary><strong>Local offline tests</strong></summary>

Run in the repository root. Tests use synthetic material and temporary directories. Real-account login, pairing and round trips need separate verification.

```powershell
python -B -m unittest discover -s tests
node --test assets/receiver/tests/flow.test.mjs
```

</details>

## Support the project

If this saves you a few searches through chat history, give the project a **Star**. To report a problem, [open an Issue](https://github.com/Yolotd/wechat-yuque-board-sync/issues) with reproducible steps and sanitized details.

---

<sub>An independent project with no official affiliation to WeChat, Yuque or Board. Original code and documentation use the <a href="LICENSE">MIT license</a>. Third-party software, models and trademarks retain their own terms.</sub>
