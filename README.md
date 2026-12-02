# Home Assistant Update Center

[![Add repository in My Home Assistant](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2FZataralee%2Fhome-assistant-update-center)

Update Center is an experimental Home Assistant OS app for Core 2026.11 and later. It discovers pending updates, plans a queue by priority, and runs it one item at a time. Its dashboard shows what is ready, what needs attention, and which completed updates have a recovery path. The repository and its container images must be public for the button above to work on a new Home Assistant installation.

## Screenshots and user guide

[Read the setup, settings, recovery, and troubleshooting guide](update_center/DOCS.md). Screenshots below show synthetic data from the local demo.

![Update Center queue with demo updates](docs/screenshots/update-queue.png)

[Schedule and rules screenshot](docs/screenshots/schedule-and-rules.png) · [In-app GitHub issue report screenshot](docs/screenshots/report-an-issue.png)

## Try the dashboard locally

Run this from the repository root with Node.js 24.

```powershell
node update_center/server.mjs --demo
```

Open [the local demo](http://127.0.0.1:8099). Demo mode binds to loopback and uses simulated updates and restores. It starts with a clean queue and settings on each launch.

## Install on Home Assistant OS

1. Use the My Home Assistant button, or open **Settings → Apps → Install app → Repositories** and add `https://github.com/Zataralee/home-assistant-update-center`.
2. Open **Update Center** in the app store. Select **Install**, then **Start**.
3. Select **Open Web UI**. Enable **Show in sidebar** if you want direct access. The UI requires a Home Assistant administrator.
4. Open **Schedule & rules** to choose days, a start time, update priorities, a backup destination, and a notification destination. Automatic installs start off. Opening the app checks for updates and shows the plan.
5. For Marketplace, open **Settings → Marketplace** and accept its notice as an administrator. Then use **Enable Marketplace updates** in Update Center to create its installer automation. Home Assistant's UI-managed automations must be loaded. The automation is restricted to Marketplace update entities and appears in the normal Automations list.

The Supervisor `manager` role covers app and system updates, update discovery, backup targets and jobs, recovery, and required restarts. The Core API covers discovery of update entities, Marketplace actions, administrator verification, and alerts. The manifest uses administrator-only ingress without host networking, host directory mappings, or published ports.

## Scheduling and failures

- A scheduled run starts once per selected local calendar day, at or after the chosen time if the app was offline. The default time zone comes from the Supervisor. You can override it with an IANA zone such as `America/Los_Angeles`.
- The planner takes a snapshot at the start of each run. It orders enabled categories by your settings and items within a category by name. Releases that appear or change during the run are considered on the next run. A started run can finish past the scheduled start time.
- A failed operation pauses the remaining queue. **Retry** checks that the target is idle and still matches the original plan. **Skip** marks it skipped for the current run, and **Resume** starts the remaining work. Pause and cancel take effect after the current operation.
- Failures go to the notification bell by default. To send them elsewhere, select a named notification action from Home Assistant or choose **Send a notification message** and select one notification entity. After saving, use **Test saved notification** to check the route. Delivery retries when Core is available. The dashboard also records failures locally.
- If you want an app to wait for Update Center, turn off its own **Auto update** toggle. Supervisor and its system plugins normally update on their own and show as managed by Supervisor when updates are pending.

## Backups and recovery

With backups enabled, Update Center verifies a Supervisor backup before installing. A failed or unverified backup pauses the run before the install step. App backups include the app and its data. Other updates get a Home Assistant backup. Select the Supervisor default, local storage, or a storage mount configured for backups. Destinations managed by Core, including Home Assistant Cloud and Google Drive, appear disabled for Supervisor backups. Update Center creates backups without a separate archive password, so use storage you control. Backups stay visible in **Settings → System → Backups** and count toward storage use.

| Update type | Install | Revert |
| --- | --- | --- |
| Core | Installs the planned version and waits for Core to come back | Restores the recorded Core backup, including configuration and included history |
| Apps | Uses the Supervisor store and verifies the installed version | Restores that app and its data from its pre-update backup |
| Marketplace | Uses its native update entity and restarts Core if required | Reinstalls the previous version while the repository still offers it |
| Home Assistant OS | Stages the version and reboots the host | Boots the previous slot if it still contains the recorded version |
| Supervisor and system plugins | Uses native endpoints when eligible for managed installation | Plugins can request the prior image when Supervisor's auto-update is off. Supervisor itself has no production downgrade API |
| Other integrations and device firmware | Installs any eligible update entity that supports installation | Requests the prior version for targets that support installing a specific version. The integration or manufacturer decides whether that version is available and can be installed |

Reverts require confirmation. A successful revert holds that specific release from future runs until you release it or a different version becomes available. Restores can discard changes made after the backup. Device updates that Home Assistant only reports are visible for manual follow-up. Devices that never expose update information to Home Assistant and services managed outside it are outside discovery.

## Issue reports and privacy

Open **Report an issue** and write a title and description. Review the body before opening the GitHub draft. GitHub receives the reviewed draft when you open it and publishes the issue when you submit it on GitHub. Issues are visible to everyone who can access the repository. Update Center works without GitHub credentials and sends no background telemetry.

**Offer diagnostic logs** is off on new installations and on upgrades from releases without the setting. With it enabled, each report still starts without diagnostics. Select **Include diagnostics in this report** to preview an excerpt of up to eight recent update operations. The excerpt contains only update categories, operation types, steps, outcomes, and whether a backup was recorded. It excludes raw error text, entity names and IDs, passwords and tokens, network addresses, device versions, backup references, and timestamps. Update Center keeps your draft in the browser. Review any private information you enter into the description yourself.

## Git and releases

Use `update_center/config.yaml` as the source for the container name, version tag, and architectures. The **Build Update Center images** workflow builds and checks an OCI image for each declared architecture on app changes. A manual dispatch with an exact `publish_version` is the explicit GHCR publishing step. The workflow refuses to overwrite a published version.

When public rollout is approved, first land the workflow and its metadata script on the default branch if they are not already there. Dispatch the workflow on the reviewed app commit. After the image is published, set its package visibility to public and verify that both architectures can pull it without credentials. Then advance the default branch to the app version and make the repository public. The stable slug is `update_center`.

## Verification

`node --test update_center/test/*.test.mjs` exercises the queue, simulated Supervisor/Core responses, and diagnostic privacy. The browser demo exercises the full interface, including a simulated update and revert.

Beta verification used a clean amd64 HAOS 18.4 VM with Core 2026.11.3, an isolated Git catalog, and a loopback container registry. The beta was added, installed, and started from a prebuilt image. Upgrading from 0.1.7 preserved settings. A missing backup destination paused a disposable app update before install and left its old version running. The amd64 and aarch64 images were built and inspected. The HAOS install and upgrade checks ran on amd64.

[Home Assistant app ingress](https://contributors.home-assistant.io/apps/guides/ingress/) · [Supervisor backups](https://contributors.home-assistant.io/apps/supervisor-api/backups/) · [OS update and boot slots](https://contributors.home-assistant.io/apps/supervisor-api/host/#os) · [Marketplace updates](https://www.home-assistant.io/integrations/marketplace/#keeping-installations-up-to-date)
