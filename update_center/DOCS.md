# Update Center

Open **Open Web UI** to see the update queue and start an automatic check. Scheduled updates start disabled. Use **Schedule & rules** to choose days, priority, backups, and notifications. The app runs one update at a time and pauses on failure.

Under **Backups & alerts**, choose the default Supervisor location, local storage, or a configured backup mount. Home Assistant supplies the notification actions and entities. Pick the notification bell or one notification destination, save, then use **Test saved notification** to check delivery.

To install community integration updates, accept the notice in Home Assistant's Marketplace and then select **Enable Marketplace updates** in Update Center.

Use **Review** beside a held or failed update to see its reason and available action. **Needs attention** gathers issues and lets you select several disabled Marketplace updates. Review and confirm the devices or update entities to enable. Each row shows progress and the result as Update Center rechecks Home Assistant. Installations happen during an update run.

**Activity & recovery** shows the update history and available reverts. A restore can discard changes made since the selected backup.

**Report an issue** lets you review a GitHub draft. Diagnostic sharing starts off. You can enable the option and choose whether to include the sanitized excerpt for each report. GitHub receives the preview when you open the draft and creates an issue when you submit it there.
