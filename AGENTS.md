# Update Center workflow

- Keep changes in this dedicated Git repository. Run `node --test update_center/test/*.test.mjs` and check changed JavaScript files before committing.
- Commit each verified change and push it to its GitHub upstream before reporting it as complete. Verify the upstream commit. Leave GitHub private through Dell testing and verification.
- Deploy to the Dell from a commit already on `origin/main`. Keep scheduled updates and diagnostic sharing off on a fresh install.
- Preserve the review step for issue reports. Never add raw logs, Home Assistant configuration, identifiers, or credentials to outgoing diagnostics, issues, or Git.
