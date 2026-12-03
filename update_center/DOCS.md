# Using Update Center

## First run

1. Add the repository with the **Add repository in My Home Assistant** button on the main README. In Home Assistant OS, you can also add the repository URL from **Settings → Apps → Install app → Repositories**.
2. Select **Update Center → Install → Start → Open Web UI**. Use a Home Assistant administrator account. **Show in sidebar** is optional.
3. Switch between **Ready for next run** and **Needs attention** in the **Update queue**. Choose **Update now** beside one ready item, or use **Run updates** to install the queue in priority order. Review the versions and confirm. Scheduled installs are off on a new installation.

## Settings and options

| Option | What it does |
| --- | --- |
| Scheduled updates, days, start time, time zone | Enable automatic installs and set the main schedule. Use the detected time zone or enter an IANA name such as `America/Los_Angeles`. |
| Individual update timing | Give a selected app or integration a separate schedule or review countdown. |
| Priority and categories | Choose which update categories are eligible and which run first. Items within a category are sorted by name. |
| Restart Home Assistant after every update | On by default. Turn it off to restart only when required. Core and OS updates still use their own restart. |
| Back up before updates and backup destination | Verify a backup before installing. Use the Supervisor default, local storage, or a configured backup mount. An unsuccessful backup pauses the queue. Core-only locations such as Home Assistant Cloud and Google Drive cannot be selected here. |
| Notification action and target | Use the Home Assistant notification bell or a supported notification action. For **Send a notification message**, pick one entity. Save, then choose **Test saved notification**. |
| Exclude individual items | Enter one update ID per line to leave those items out of the plan. |
| Offer diagnostic logs | Off by default. Enables a separate, optional diagnostic excerpt for each issue report. |

For community integration updates, first accept the notice under **Settings → Marketplace** in Home Assistant, then use **Enable Marketplace updates** in Update Center. That enables discovery and installation of Marketplace-managed updates; it is separate from installing Update Center through **Apps**.

## Set timing for one app or integration

1. In **Schedule & rules → Individual update timing**, check the item and choose **Edit**. Apps and integrations that expose an update source can be configured even when they're current.
2. Choose **After a review countdown** and enter the number of days to review a release. The timer starts when Update Center first detects that version, survives a restart, and resets when it detects a different version. Or choose **On a separate schedule**, select a day or **Every day**, and enter a start time in the configured time zone.
3. Choose **Next install only** to return the item to the main schedule after Update Center verifies one successful install, or **Every new release** to keep the rule. Save settings.

The **Scheduled updates** switch controls all automatic installs. A due item can join the queue once the current run finishes. The queue still honors category pauses, exclusions, backups, and restarts. **Update now** and **Run updates** are explicit manual actions that can install releases before their scheduled time. Disable any separate auto-update setting for the app or integration if you want Update Center to control when it installs.

## When an update pauses

Open **Needs attention** or **Review** beside the item. Fix the underlying problem, then use **Retry**, or **Skip** the item and **Resume** the remaining queue. Check the **Now updating** and **Up next** indicators before restarting or changing anything yourself. **Activity & recovery** lists completed operations and supported reverts. A restore can discard changes since the backup, and some providers do not offer a previous version.

## Updating Update Center

Install Update Center from its app repository to receive versioned updates. When Supervisor offers a new version, it appears in Home Assistant Updates and Update Center sends one notification to the Home Assistant bell for that version. Source-code changes on GitHub become installable after the app repository advertises the new version and its matching container image is available.

If you use Update Center to install its own release, it runs last and confirms the version after the app reconnects. If you enabled Home Assistant's native **Auto update** switch for this app, Supervisor manages its install. To recover from a failed self-update, use the pre-update app backup from Home Assistant Backups if one was created. Developer copies installed as local apps follow their local app files.

## Report a problem from the app

1. Choose **Report an issue** in the sidebar, or **Report issue** on a failed operation.
2. Enter a short title, what you expected, what happened, and steps to reproduce. For installation problems, include your Home Assistant OS/Core versions and whether you're on x86-64 or ARM64. Do not include passwords, tokens, addresses, or raw logs.
3. Read the preview. Diagnostics are off by default. If you enabled the option, you can include a short, sanitized excerpt for this report.
4. Choose **Open GitHub draft**, review it on GitHub, then submit it there. If the report is too long to prefill, use **Copy report** and paste it into the blank issue the app opens. Opening the draft sends the preview to GitHub; it does not post the issue.

If the app won't start, use [GitHub Issues](https://github.com/Zataralee/home-assistant-update-center/issues) directly. Once the repository is public, submitted issues will be public.

## Screenshots

These screenshots use the app's demo mode, not a live Home Assistant installation.

- [Update queue](../docs/screenshots/update-queue.png)
- [Schedule and rules](../docs/screenshots/schedule-and-rules.png)
- [Report an issue](../docs/screenshots/report-an-issue.png)
