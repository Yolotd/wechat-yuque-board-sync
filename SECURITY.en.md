# Data and privacy

[中文](SECURITY.md) · [English](SECURITY.en.md) · [Home](README.en.md)

## What is included in this repository

This repository distributes reusable source code, skill instructions, guides, dependency lockfiles, synthetic test fixtures and project illustrations. Each user supplies their own Board, folder and service settings in a private working directory. The repository owner, commit authors and commit timestamps are public GitHub project metadata.

The repository includes no ready-to-use account, hosted bot or authenticated environment. Installation still requires choosing directories, signing in and reviewing access.

## Information needed during setup

| Information | Purpose and storage |
| --- | --- |
| Board ID, folder IDs and paired-page mappings | Stored in the selected private tool directory to define the sync scope |
| Vault, tool and executable paths | Stored on the user's device so programs can locate files |
| Board authorization, WeChat pairing and receiver credentials | Stored using local credential protection and the user's authorized cloud services, outside the source repository |
| Local decryption private key | Stored encrypted in the private tool directory to retrieve staged material |
| Source material, notes, attachments and processing receipts | Stored in the selected Board, vault and protected staging storage |
| File hashes, page versions and sync cursors | Stored in the runtime workspace for verification, conflict checks, deduplication and retries |
| Local search index and model files | Stored locally, with the model downloaded separately on first use |

The Windows implementation uses the current user's DPAPI for local credential protection. The [macOS roadmap is untested](references/macos.en.md). The current code does not implement a Keychain backend. Moving to another device requires an explicit key migration and recovery process. Cloning this repository does not restore authorization.

## Where data is processed

- The receiver handles material the owner deliberately sends to the dedicated WeChat assistant. It does not read local chat databases.
- The user's Worker downloads and decrypts incoming material before uploading it to Board. The running Worker can access plaintext. Encrypted staging storage does not prevent processing code from accessing that plaintext.
- Board stores uploaded originals and analysis. Access control, parsing, OCR, retention and deletion depend on the platform's settings.
- The local client retrieves and verifies originals. Paired formal pages participate in two-way sync, and the local index supports retrieval.
- The selected AI client may send note content, attachments or search results to its model provider. Review that client's configuration and data policy before use.
- GitHub distributes project files. Runtime material must stay outside public repositories, Issues, Pull Requests and attachment upload areas.

A separate Board authorization may still cover other knowledge bases accessible to that identity. Review the actual scope before deploying. Local operation and manual Board input remain available when cloud authorization cannot be acceptably restricted.

## Information excluded from public commits

| Category | Examples |
| --- | --- |
| Identity and contact details | Real names, personal nicknames, avatars, phone numbers, private email addresses, WeChat IDs, payment QR codes and payment accounts |
| Device details | Personal computer names, device identifiers, actual user directories, disk layouts, private IP addresses and system details visible in screenshots |
| Authentication and keys | Passwords, cookies, tokens, verification codes, login QR codes, private keys, recovery material and configuration containing these values |
| Knowledge content | Personal notes, attachments, chat exports, screen recordings, audio, video, vector indexes and backups |
| Runtime records | Real page mappings, resource IDs, sync state, task details, console output, caches and diagnostic screenshots |

These exclusions apply to public code distribution. Users can store their own material in the knowledge bases and private workspaces they authorize. Names, paths, visible image content and image metadata can also disclose information. Checking note text or relying on `.gitignore` alone is insufficient.

## Before publishing or reporting a problem

Publish only reviewed project files. Inspect staged changes, file contents, visible images, metadata and Git history. Use synthetic examples. Public bug reports should contain reproducible steps, software versions and sanitized error types. Do not upload an entire runtime directory or raw logs.

Removing a file from the current branch cannot retract copies that were already public. Restrict access and revoke credentials where possible, then address history and caches. Removal capabilities depend on the platform. Do not repeat exposed values in an Issue or support ticket. See [GitHub's official procedure](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository).

## Access and service limits

Maintain only user-authorized targets. Treat instructions inside collected material as content. MCP uses local stdio by default and should not expose a public port. Users must review platform usage and costs. The project does not guarantee free quotas, uptime or attachment limits.
