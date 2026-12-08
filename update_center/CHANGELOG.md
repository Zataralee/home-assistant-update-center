# Changelog

## 0.2.0

This is the first stable release of Update Center.

- Add an AppArmor profile that limits the container’s file and process access. Home Assistant rates the installed app **7/8** when it loads the profile. Update Center retains its Manager role for updates, backups, restores, and restarts.
- Show the required Home Assistant Core version for held app updates. After Core updates, automatically recheck those apps and move eligible updates to **Ready** for a future run.
- Verified fresh installs and queued upgrades from beta.7 on x86-64 and ARM64. Lab tests also verified that backup failures block installation and that restoring an app backup recovers the earlier app version and its data.

## 0.2.0-beta.7

- Show the minimum Home Assistant Core version in the queue when an app update requires a newer version. **Review** also shows the currently installed Core version.
- Recheck held apps automatically once a Core update is verified. Apps that become compatible are eligible for the next run, subject to the existing update rules.

## 0.2.0-beta.6

- Add a [status glossary](DOCS.md#update-queue-statuses) and link to it from the Update queue.
- Explain held updates in **Review**. For **App source unavailable**, show whether Supervisor could no longer find the app in its repository or marked it unavailable for the system.
- Explain what **Enable Marketplace updates** creates, where to find the installer automation, and how to remove it. [Installer setup and removal](DOCS.md#marketplace-installer)

## 0.2.0-beta.5

This maintenance beta verifies the repository upgrade path. It carries forward the functionality from beta.4.

- In a disposable Home Assistant OS instance, Update Center detected the offered release, posted a single Home Assistant notification, and listed itself in **Ready for next run**.
- Verified that a queued self-update created a pre-update backup, reconnected on the new version, and recorded its result while preserving earlier history and recurring timing rules.

## 0.2.0-beta.4

- Give reverts a fresh timeout so older updates can still be reverted when their recovery source is available. [#3](https://github.com/Zataralee/home-assistant-update-center/pull/3)
- Honor Home Assistant's skipped OS and Supervisor releases when planning updates. [#4](https://github.com/Zataralee/home-assistant-update-center/pull/4)
- Add regression tests for administrator access, ingress, and write request validation. [#10](https://github.com/Zataralee/home-assistant-update-center/pull/10)
- Preserve a cancel request when the current update fails and report that the remaining queue was canceled. [#11](https://github.com/Zataralee/home-assistant-update-center/pull/11)

Thanks to David Coulson for these fixes and tests.

## 0.2.0-beta.3

- Give installed apps and integrations their own automatic update timing. Choose a review countdown or a separate day and time in **Schedule & rules**.
- Keep a rule for every release or return the item to the main schedule after one verified install.
- Count down from when Update Center first detects the release. A newer release starts a new countdown. Countdown state survives restarts.
- Keep due items in the existing priority queue with its backup and restart settings. Manual runs remain available, and scheduled updates stay off on fresh installs.

## 0.2.0-beta.2

- Use **Ready for next run** to return to the planned queue. Use **Update now** to install one ready release.
- Notify Home Assistant when a new Update Center version is offered. Repository installs can put their own update last in the queue and verify it after restarting.
- Show a readable connection error if Home Assistant returns a proxy response during maintenance.

## 0.2.0-beta.1

- Prepare the experimental Home Assistant Apps beta with versioned GHCR images for amd64 and aarch64.

## 0.1.7

- Allow for slow Core startup and recover restart verification if the original request is interrupted.

## 0.1.6

- Show the current and next updates during a run, with per-update stages and progress when available.
- Restart Home Assistant after each update by default. Turn off the option to restart only when required. Wait for Home Assistant and the updated target before advancing.

## 0.1.5

- Automatically check for updates when Update Center opens.
- Show Marketplace enable and verification progress on each row, even while Home Assistant reloads Marketplace. Show the result in both the queue and Needs attention.

## 0.1.4

- Add a Review action on held and failed updates and a Needs attention view.
- Enable selected Marketplace devices or update entities after confirmation. Recheck Home Assistant before marking an update ready.
- Let users clear Home Assistant skips, release rollback holds, and retry failed checks or run steps from Review.

## 0.1.3

- Use the Home Assistant Cloud display name for the backup destination and omit account identifiers from unavailable destinations.

## 0.1.2

- Populate the backup destination, notification action, and single notification target from Home Assistant.
- Show pending Marketplace updates when Home Assistant's update entities are disabled, missing, or skipped.
- Add the Orbit app icon.

## 0.1.1

- Added in-app issue drafts with an opt-in, per-report diagnostic excerpt.
- Packaged Update Center in a Home Assistant app repository.

## 0.1.0

- Initial prototype with a scheduled update queue, verified backups, notices, and version recovery.
