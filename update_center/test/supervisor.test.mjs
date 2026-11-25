import assert from 'node:assert/strict';
import test from 'node:test';
import { EndpointError, SupervisorAdapter } from '../supervisor.mjs';

function fixture(bridgeInstalled = true) {
  const adapter = new SupervisorAdapter('test-token');
  adapter.calls = [];
  const states = [
    {entity_id: 'update.renamed_core', state: 'on', attributes: {title: 'Home Assistant Core', supported_features: 1}},
    {entity_id: 'update.card', state: 'on', attributes: {friendly_name: 'Card', installed_version: '1', latest_version: '2', supported_features: 3}},
    {entity_id: 'update.bulb', state: 'on', attributes: {friendly_name: 'Bulb', installed_version: '1', latest_version: '2', supported_features: 0, device_class: 'firmware'}},
  ];
  adapter.request = async (path, data) => {
    adapter.calls.push([path, data]);
    if (path === '/core/api/states') return states;
    if (path === '/core/api/states/update.card') return states[1];
    if (path === '/core/api/config/automation/config/update_center_marketplace_v1') {
      if (data) return {result: 'ok'};
      if (!bridgeInstalled) throw new EndpointError('Missing', {status: 404});
      return {alias: 'Update Center Marketplace installer'};
    }
    if (path === '/core/info') return {version: '2026.11.2', version_latest: '2026.11.3', update_available: true};
    if (path === '/supervisor/info') return {version: '1', version_latest: '2', update_available: true, auto_update: true, timezone: 'America/Los_Angeles'};
    if (path === '/addons') return {addons: [{slug: 'core_mqtt', name: 'MQTT', version: '1', version_latest: '2', update_available: true}]};
    if (path === '/os/info') return {version: '18.2', version_latest: '18.3', update_available: false, version_pending: '18.3'};
    return {};
  };
  adapter.ws = async (type, options) => {
    if (type === 'config/entity_registry/list') return [
      {entity_id: 'update.renamed_core', platform: 'hassio'},
      {entity_id: 'update.card', platform: 'marketplace'},
    ];
    if (type === 'subscribe_system_state') return {home_assistant_restart_required: false};
    if (type === 'repairs/list_issues') return {issues: [{domain: 'marketplace', issue_id: 'restart_required_123_2'}]};
    if (type === 'subscribe_events') {
      assert.equal(options.params.event_type, 'update_center_marketplace_result');
      await options.onSubscribe();
      const input = adapter.calls.at(-1)[1];
      const event = {data: {request_id: input.request_id, succeeded: true}};
      assert(options.select(event));
      return event;
    }
  };
  return adapter;
}

test('discovery merges Supervisor and Core without duplicates and exposes manual updates', async () => {
  const adapter = fixture(false);
  const inventory = await adapter.list();
  assert.equal(inventory.errors.length, 0);
  assert.equal(inventory.items.some((item) => item.key === 'update.renamed_core'), false);
  assert.equal(inventory.items.find((item) => item.key === 'supervisor').reason, 'Managed by Supervisor');
  assert.equal(inventory.items.find((item) => item.key === 'os').to, '18.3');
  assert.equal(inventory.items.find((item) => item.key === 'update.bulb').reason, 'Install through the device or integration');
  assert.equal(inventory.items.find((item) => item.key === 'update.card').reason, 'Enable Marketplace automation');
  await adapter.configureMarketplace();
  assert.equal(adapter.calls.at(-1)[1].triggers[0].event_type, 'update_center_marketplace_install');
});

test('native Marketplace calls the automation and observes 2026.11 restart repairs', async () => {
  const adapter = fixture();
  const item = (await adapter.list()).items.find((item) => item.key === 'update.card');
  await adapter.install(item);
  const [endpoint, body] = adapter.calls.at(-1);
  assert.equal(endpoint, '/core/api/events/update_center_marketplace_install');
  assert.equal(body.target, 'update.card');
  assert.equal(body.version, '2');
  assert.equal((await adapter.observe(item)).restart, true);
});
