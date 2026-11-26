# Update Center workflow

- Keep changes in this dedicated Git repository. Run `node --test update_center/test/*.test.mjs` and check changed JavaScript files before committing.
- Push verified changes to a private review branch while publication is pending. Verify the upstream commit.
- Deploy to the existing test Home Assistant from a commit already on `origin/main`. Use a clean HAOS instance for beta installation and upgrade checks. Keep scheduled updates and diagnostic sharing off on a fresh install.
- Preserve the review step for issue reports. Never add raw logs, Home Assistant configuration, identifiers, or credentials to outgoing diagnostics, issues, or Git.
