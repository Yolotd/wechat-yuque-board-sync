# macOS roadmap · Untested

[中文](macos.md) · [English](macos.en.md) · [Home](../README.en.md)

**This is an implementation roadmap. Both Apple Silicon and Intel Macs are untested.** Initialization, credential protection, WeChat retrieval and scheduled tasks currently include Windows-specific code. This document defines the adaptation and verification work. It is not a tested Mac installer.

## Intended workflow

Keep the same flow. The cloud receiver sends owner-submitted WeChat material to Board. A Mac retrieves originals into Obsidian. A trusted AI reads the material and submits sourced analysis. Board organizes and archives verified results. Users who need only paired-page synchronization can validate local files and Board first.

The Cloudflare Worker runs independently of the computer's operating system. Deployment tools, authorization, local keys and retrieval must still be verified on Mac. While the Mac is off, only an authorized deployed receiver continues to run. Local work waits until the Mac is available.

## Required adaptations

| Current code | Planned Mac implementation | Acceptance evidence |
| --- | --- | --- |
| `scripts/start.py` defaults to `board.exe` | Verify an official CLI for the processor architecture and supply the actual `board` path | Owner login and target-library reads succeed, with write access checked separately |
| `local/secure.py` uses Windows DPAPI | Add a macOS Keychain backend behind the existing storage interface | Credential round trips, restart behavior and access denial are verified |
| `local/sync.py` uses `msvcrt.locking` | Use `fcntl.flock` for equivalent exclusive locking and cleanup | Concurrent runs do not duplicate writes and interrupted runs recover |
| `local/pair.py` uses `os.startfile` | Invoke system `open` with an argument array and private temporary QR storage | Owner pairing, expiry and cleanup work |
| `local/secure.py` selects `cf.cmd` | Resolve the workspace-installed `cf` executable | Locked dependencies, builds and deployment previews use the intended account |
| `scripts/windows-tasks.ps1` | Add user-level `launchd` LaunchAgents | Login and interval triggers run without duplicate jobs |
| Local embedding environment | Verify Python, ONNX Runtime and tokenizer architecture compatibility | Search returns the correct page and lines, with incremental indexing |
| MCP command paths | Use an absolute virtual-environment Python path and argument array | The actual desktop client can list tools, read and search after restarting |

The formal-page engine already contains a POSIX lock branch. That alone does not establish Mac compatibility. The receiver has a separate Windows-only lock. Windows-encrypted files require an explicit migration plan. Do not put secrets in shell arguments, LaunchAgent property lists or the repository.

## Stage 1 · Environment and read-only access

1. Identify Apple Silicon or Intel and note software versions. Public feedback should contain compatibility information without device identifiers.
2. Select architecture-compatible releases from the official Obsidian, Python and Node.js distribution channels. Create an isolated Python environment and check executable architectures.
3. Check Board's current official distribution for a macOS CLI. If it is unavailable or unverified, record the blocker and retain the Board web interface. This roadmap supplies no speculative installation command.
4. Let the owner sign in, select a library or create a private practice library. Verify IDs, roles and folders using read-only operations.
5. Choose separate empty vault and tool directories. Check Unicode and space-containing paths and file permissions. Keep source code, runtime settings and notes in separate locations.

Complete this stage before a write experiment.

## Stage 2 · Manual round trip for one formal page

1. Adapt initialization and executable paths. Pair one authorized synthetic Markdown page.
2. Preview the Board download and compare the complete text and resource ID.
3. Change one local test paragraph, preview the sync and read the result back from Board.
4. Change another paragraph in Board and retrieve it. Verify that simultaneous edits preserve both versions as a conflict.
5. Check locks, backups, atomic replacement, case differences, Unicode filenames and repeated execution. Record actual results for every case.

## Stage 3 · Search and AI access

Start with keyword search. Then verify model download and fingerprints, incremental indexing and a second unchanged run with no new embeddings. Merge the local MCP entry into the selected client's supported configuration format. Test read-only tools before authorized edit previews. A client limited to reading files cannot claim to have performed synchronization.

## Stage 4 · WeChat and the cloud receiver

Complete Keychain, retrieval-lock, QR-window and deployment-tool adaptations first. The owner authorizes a separate Board identity and reviews permissions and cloud quotas. Build and preview before an authorized deployment. The owner scans the QR code.

Test text, links, images, captioned attachments, pure attachments, duplicate submissions, 60-second groups and the literal command `下一条`. Read back the actual originals and compare SHA-256 values. Test large files and share cards separately. A link test does not verify video handling. Finally, send material while the Mac sleeps and confirm recovery without duplicates after wake.

## Stage 5 · Scheduled organization

Use user-level LaunchAgents. Specify absolute executable paths, argument arrays and a working directory. Keep rotated logs in the private tool directory. Verify login triggers, interval jobs and daily AI analysis independently. Do not store secrets in a plist or rely on an interactive shell's aliases and PATH.

Run every command manually before enabling automation. Test exit status, Keychain access, offline behavior and sleep recovery. Local jobs cannot run while the Mac is powered off. Verify and document the chosen missed-run behavior.

Configure the Board schedule separately. It reads cloud-hosted rules, indexes and inbox folders. The [task prompt](board-task.md) is currently in Chinese. Example times are configurable and must use the owner's chosen time zone.

## Current acceptance status

| Scope | Status |
| --- | --- |
| Apple Silicon environment and official Board CLI | Untested |
| Intel environment and official Board CLI | Untested |
| Keychain, locking and interruption recovery | Full adaptation pending, untested |
| Two-way formal-page sync, conflicts and rollback | Untested on Mac |
| Image, file, video and duplicate submissions | Untested on Mac |
| Local search and an actual MCP client | Untested on Mac |
| LaunchAgents, sleep and offline recovery | Full adaptation pending, untested |

Mark a result as passed only after testing that architecture on a real Mac. Record the major operating-system version, processor architecture, tool versions, scenarios, failures and recovery steps. Do not collect serial numbers, computer names or personal paths.

## Basis for the roadmap

- [Apple Keychain Services](https://developer.apple.com/documentation/security/keychain-services) supports protected credential storage and is the proposed replacement for the Windows-specific protection layer.
- [Apple Launch Daemons and Agents](https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPSystemStartup/Chapters/CreatingLaunchdJobs.html) describes user agents and property-list configuration.
- [Python fcntl](https://docs.python.org/3.13/library/fcntl.html) provides POSIX file-lock interfaces.

These components support the proposed design. The complete application still needs implementation and hardware validation.
