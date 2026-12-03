# Update Center workflow

- Keep changes in this dedicated Git repository. Run `node --test update_center/test/*.test.mjs` and check changed JavaScript files before committing.
- Push verified changes to a private review branch while publication is pending. Verify the upstream commit.
- Deploy public catalog releases from `origin/main` after their image is available. For a requested deployment to the existing local test app, verify the pushed test branch and build from source. Use a clean HAOS instance for beta installation and upgrade checks. Keep scheduled updates and diagnostic sharing off on a fresh install.
- Preserve the review step for issue reports. Never add raw logs, Home Assistant configuration, identifiers, or credentials to outgoing diagnostics, issues, or Git.
