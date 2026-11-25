const categories = new Set(['supervisor', 'plugin', 'app', 'core', 'marketplace', 'integration', 'firmware', 'os']);
const operations = new Set(['install', 'rollback']);
const outcomes = new Set(['done', 'failed', 'skipped', 'deferred']);
const stages = new Set([
  'prepare', 'backup-submitted', 'install-ready', 'install-submitted', 'reboot-ready', 'reboot-submitted',
]);
const safe = (choices, value) => choices.has(value) ? value : 'unknown';

export const issueUrl = 'https://github.com/Zataralee/home-assistant-update-center/issues/new';

export function issueSupport(state, version) {
  if (state.settings.shareDiagnostics !== true) return {version, issueUrl, diagnostics: null};
  return {
    version, issueUrl,
    diagnostics: {
      format: 1,
      recentOperations: state.history.slice(0, 8).map((entry) => ({
        category: safe(categories, entry.item?.category),
        operation: safe(operations, entry.operation),
        outcome: safe(outcomes, entry.outcome),
        step: safe(stages, entry.step),
        backupRecorded: Boolean(entry.item?.backupSlug),
      })),
    },
  };
}
