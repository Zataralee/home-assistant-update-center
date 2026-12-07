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

test('current apps and integrations have timing targets before an update is released', async () => {
  const adapter = fixture();
  const request = adapter.request;
  adapter.request = async (path, ...args) => {
    if (path === '/addons') return {addons: [{slug: 'core_mqtt', name: 'MQTT', update_available: false}]};
    if (path === '/core/api/states') return [{entity_id: 'update.renamed', state: 'off',
      attributes: {title: 'Integration', installed_version: '2', latest_version: '2', supported_features: 1}}];
    return request(path, ...args);
  };
  const ws = adapter.ws;
  adapter.ws = (type, options) => type === 'config/entity_registry/list'
    ? [{entity_id: 'update.renamed', id: 'registry-id', platform: 'examples'}] : ws(type, options);
  const inventory = await adapter.list();
  assert.deepEqual(inventory.timingTargets, [
    {key: 'app:core_mqtt', name: 'MQTT', category: 'app'},
    {key: 'integration:registry-id', name: 'Integration', category: 'integration'},
  ]);
  assert(!inventory.items.some(({timingKey}) => timingKey));
});

test('unavailable apps stay held and identify the Supervisor flag for Review', async () => {
  const adapter = fixture();
  const request = adapter.request;
  const app = {name: 'App', version: '1', version_latest: '2', update_available: true};
  adapter.request = async (path, ...args) => path === '/addons' ? {addons: [
    {...app, slug: 'missing_app', detached: true, available: true},
    {...app, slug: 'unavailable_app', detached: false, available: false},
    {...app, slug: 'ready_app', detached: false, available: true},
  ]} : request(path, ...args);

  const {items} = await adapter.list();
  for (const [slug, flag] of [['missing_app', 'detached'], ['unavailable_app', 'unavailable']]) {
    const item = items.find(({key}) => key === slug);
    assert.equal(item.reason, 'App source unavailable');
    assert.equal(item.appAvailability, flag);
  }
  const ready = items.find(({key}) => key === 'ready_app');
  assert.equal(ready.reason, '');
  assert.equal(ready.appAvailability, undefined);
});

test('Core requirements come from the matching app release in the store', async () => {
  const adapter = fixture();
  const request = adapter.request;
  const app = {slug: 'ha_mcp', name: 'Home Assistant MCP Server', version: '9.3.0',
    version_latest: '9.4.0', update_available: true, available: false, homeassistant: '2026.11.0'};
  let installedCore = '2026.11.3';
  let offeredVersion = app.version_latest;
  let storeAvailable = true;
  let minimum = '2026.12.0b0';
  adapter.request = async (path, ...args) => {
    if (path === '/core/info') return {version: installedCore, version_latest: '2026.12.0', update_available: true};
    if (path === '/addons') return {addons: [app]};
    if (path === '/store/addons') {
      if (!storeAvailable) throw new EndpointError('Store unavailable', {status: 503});
      return {addons: [{slug: app.slug, version_latest: offeredVersion, homeassistant: minimum}]};
    }
    return request(path, ...args);
  };
  const review = async () => (await adapter.list()).items.find(({key}) => key === app.slug);

  const blocked = await review();
  assert.equal(blocked.reason, 'App source unavailable');
  assert.equal(blocked.requiredCoreVersion, '2026.12.0b0');
  assert.equal(blocked.installedCoreVersion, '2026.11.3');
  offeredVersion = '9.5.0';
  assert.equal((await review()).requiredCoreVersion, undefined);
  offeredVersion = app.version_latest;
  storeAvailable = false;
  assert.equal((await review()).reason, 'App source unavailable');
  assert.equal((await review()).requiredCoreVersion, undefined);

  storeAvailable = true;
  installedCore = '2026.12.0b2';
  minimum = '2026.12.0b10';
  assert.equal((await review()).requiredCoreVersion, minimum);
  installedCore = '2026.12.0';
  assert.equal((await review()).requiredCoreVersion, undefined);
  app.available = true;
  assert.equal((await review()).reason, '');
});

test('repository self-updates use the exact native Core update entity', async () => {
  const adapter = fixture();
  const slug = 'test_update_center';
  const entity = 'update.renamed_update_center';
  const app = {slug, name: 'Update Center', version: '1', version_latest: '2', update_available: true};
  const state = {state: 'on', attributes: {installed_version: '1', latest_version: '2', supported_features: 29}};
  const originalRequest = adapter.request;
  let repository = 'test';
  adapter.request = async (path, ...args) => {
    if (path === '/addons') return {addons: [app]};
    if (path === '/addons/self/info') return {...app, repository};
    if (path === `/core/api/states/${entity}`) return state;
    return originalRequest(path, ...args);
  };
  let disabled = null;
  const ws = adapter.ws;
  adapter.ws = (type, options) => type === 'config/entity_registry/list'
    ? [{entity_id: entity, platform: 'hassio', unique_id: slug + '_version_latest', disabled_by: disabled}]
    : ws(type, options);
  const selfUpdate = async () => (await adapter.list()).items.find((item) => item.key === slug);

  const item = await selfUpdate();
  assert.equal(item.reason, '');
  assert.equal(item.ownApp, true);
  await adapter.install(item);
  assert.deepEqual(adapter.calls.at(-1), ['/core/api/services/update/install', {entity_id: entity}]);
  state.attributes.latest_version = '3';
  await assert.rejects(adapter.install(item), /no longer offering the planned/);
  disabled = 'user';
  assert.match((await selfUpdate()).reason, /Enable this app/);
  repository = 'local';
  const local = await selfUpdate();
  assert.equal(local.ownApp, undefined);
  assert.match(local.reason, /local build/);
});

test('OS and Supervisor releases skipped in Home Assistant are held back', async () => {
  const adapter = fixture();
  const osEntity = 'update.home_assistant_operating_system_update';
  const supervisorEntity = 'update.home_assistant_supervisor_update';
  const request = adapter.request;
  adapter.request = async (path, ...args) => {
    if (path === '/os/info') return {version: '18.2', version_latest: '18.3', update_available: true};
    if (path === '/supervisor/info') return {version: '1', version_latest: '2', update_available: true, auto_update: false};
    const result = await request(path, ...args);
    if (path !== '/core/api/states') return result;
    return [...result,
      {entity_id: osEntity, state: 'off', attributes: {title: 'Home Assistant Operating System', skipped_version: '18.3'}},
      {entity_id: supervisorEntity, state: 'off', attributes: {title: 'Home Assistant Supervisor', skipped_version: '2'}},
    ];
  };
  const ws = adapter.ws;
  adapter.ws = async (type, options) => {
    const result = await ws(type, options);
    return type === 'config/entity_registry/list'
      ? [...result, {entity_id: osEntity, platform: 'hassio'}, {entity_id: supervisorEntity, platform: 'hassio'}]
      : result;
  };
  const {items} = await adapter.list();
  for (const [key, entity, label] of [
    ['os', osEntity, 'Home Assistant OS'],
    ['supervisor', supervisorEntity, 'Supervisor'],
  ]) {
    const item = items.find((candidate) => candidate.key === key);
    assert.equal(item.reason, 'Skipped in Home Assistant');
    assert.equal(item.skippedEntity, entity);
    assert.equal(item.name, label);
  }
});

test('Marketplace catalog updates stay visible when their update entities cannot run', async () => {
  const adapter = fixture();
  const request = adapter.request;
  adapter.request = async (path, ...args) => {
    const result = await request(path, ...args);
    if (path !== '/core/api/states') return result;
    return [...result, {entity_id: 'update.skipped_card', state: 'off',
      attributes: {installed_version: '1', latest_version: '2', skipped_version: '2'}}];
  };
  const ws = adapter.ws;
  const repo = (id, name, extra) => ({
    id, name, installed: true, pending_upgrade: true, installed_version: '1', available_version: '2', ...extra,
  });
  adapter.ws = async (type, options) => {
    if (type === 'config/entity_registry/list') {
      const entries = await ws(type, options);
      return [
        entries[0], {...entries[1], unique_id: '1'},
        {entity_id: 'update.disabled_card', platform: 'marketplace', unique_id: '2', disabled_by: 'device', device_id: 'parent'},
        {entity_id: 'update.skipped_card', platform: 'marketplace', unique_id: '4'},
      ];
    }
    if (type === 'marketplace/repositories/list') return [
      repo('1', 'Card'), repo('2', 'Disabled Card'), repo('3', 'Missing Card'), repo('4', 'Skipped Card'),
      repo('5', 'Not installed', {installed: false}), repo('6', 'Up to date', {pending_upgrade: false}),
    ];
    return ws(type, options);
  };
  const inventory = await adapter.list();
  assert.deepEqual(inventory.errors, []);
  assert.deepEqual(inventory.items.filter((item) => item.category === 'marketplace')
    .map(({id, from, to, reason}) => [id, from, to, reason]), [
    ['update.card', '1', '2', ''],
    ['update.skipped_card', '1', '2', 'Skipped in Home Assistant'],
    ['update.disabled_card', '1', '2', 'Marketplace device disabled'],
    ['marketplace:3', '1', '2', 'Update entity missing in Home Assistant'],
  ]);
  assert.equal(inventory.items.find(({id}) => id === 'update.disabled_card').enableTarget, 'device');
  assert.equal(inventory.items.find(({id}) => id === 'update.skipped_card').skippedEntity, 'update.skipped_card');
});

test('enabling a Marketplace device checks its ownership, and entity enable touches only the update entity', async () => {
  const adapter = fixture();
  const entry = {platform: 'marketplace', unique_id: '1', disabled_by: 'device', device_id: 'device1'};
  const device = {id: 'device1', disabled_by: 'user', identifiers: [['marketplace', '1']], connections: []};
  const changes = [];
  adapter.ws = async (type, {params} = {}) => {
    if (type === 'config/entity_registry/get') return entry;
    if (type === 'config/device_registry/list') return [device];
    changes.push([type, params]);
  };
  const item = {id: 'update.card', marketplaceId: '1', enableTarget: 'device'};
  await adapter.enableMarketplaceUpdate(item);
  device.identifiers.push(['other', 'hardware']);
  await assert.rejects(adapter.enableMarketplaceUpdate(item), /not a user-disabled Marketplace device/);
  entry.disabled_by = 'user';
  await assert.rejects(adapter.enableMarketplaceUpdate(item), /Review it again/);
  await adapter.enableMarketplaceUpdate({...item, enableTarget: 'user'});
  assert.deepEqual(changes, [
    ['config/device_registry/update', {device_id: 'device1', disabled_by: null}],
    ['config/entity_registry/update', {entity_id: 'update.card', disabled_by: null}],
  ]);
});

test('Marketplace verification confirms up to date only when the entity and catalog agree', async () => {
  const adapter = fixture();
  const request = adapter.request;
  const ws = adapter.ws;
  const id = 'update.card';
  let marketplaceLoaded = false;
  adapter.request = async (path, ...args) => path === '/core/api/states'
    ? [{entity_id: id, state: 'off', attributes: {installed_version: '2', latest_version: '2'}}]
    : request(path, ...args);
  adapter.ws = async (type, args) => {
    if (type === 'config/entity_registry/list') return [{entity_id: id, platform: 'marketplace', unique_id: '1'}];
    if (type === 'marketplace/repositories/list') {
      if (!marketplaceLoaded) throw new EndpointError('Marketplace reloading', {code: 'not_loaded'});
      return [{id: '1', installed: true, pending_upgrade: false, installed_version: '2', available_version: '2'}];
    }
    return ws(type, args);
  };
  assert.deepEqual((await adapter.list([id])).currentMarketplaceEntities, []);
  marketplaceLoaded = true;
  assert.deepEqual((await adapter.list([id])).currentMarketplaceEntities, [id]);
  assert.deepEqual((await adapter.list()).currentMarketplaceEntities, []);
});

test('clear skip uses Home Assistant only for the confirmed release', async () => {
  const adapter = fixture();
  const calls = [];
  adapter.core = async (path, data) => {
    calls.push([path, data]);
    return {attributes: {skipped_version: '2'}};
  };
  const item = {skippedEntity: 'update.card', to: '2'};
  await adapter.clearSkippedUpdate(item);
  await assert.rejects(adapter.clearSkippedUpdate({...item, to: '3'}), /skipped release changed/);
  assert.deepEqual(calls, [
    ['states/update.card', undefined],
    ['services/update/clear_skipped', {entity_id: 'update.card'}],
    ['states/update.card', undefined],
  ]);
});

test('discovery keeps using update entities when the Marketplace catalog is unavailable', async () => {
  const adapter = fixture();
  const ws = adapter.ws;
  let catalogError = 'unknown_command';
  adapter.ws = async (type, options) => {
    if (type === 'marketplace/repositories/list') throw new EndpointError('Catalog unavailable', {code: catalogError});
    return ws(type, options);
  };
  for (const code of ['unknown_command', 'not_loaded']) {
    catalogError = code;
    const inventory = await adapter.list();
    assert.deepEqual(inventory.errors, []);
    assert.equal(inventory.items.find((item) => item.key === 'update.card').reason, '');
  }
  catalogError = 'unauthorized';
  const inventory = await adapter.list();
  assert.deepEqual(inventory.errors, [{source: 'Marketplace', message: 'Catalog unavailable', blocking: false}]);
  assert.equal(inventory.items.find((item) => item.key === 'update.card').reason, '');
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

test('settings options discover backup mounts, Core-only agents, and single notification destinations', async () => {
  const adapter = fixture();
  adapter.request = async (path) => {
    if (path === '/mounts') return {default_backup_mount: 'Backups', mounts: [
      {name: 'Backups', usage: 'backup', state: 'active', server: 'example.test'},
      {name: 'External', usage: 'backup', state: 'inactive'},
      {name: 'Media', usage: 'media', state: 'active'},
    ]};
    if (path === '/core/api/services') return [{domain: 'notify', services: {
      notify: {}, persistent_notification: {},
      mobile_app_phone: {fields: {message: {required: true}}},
      send_message: {target: {entity: {domain: 'notify'}}},
      address_required: {fields: {target: {required: true}}},
    }}];
    if (path === '/core/api/states') return [
      {entity_id: 'notify.phone', state: 'unknown', attributes: {friendly_name: 'Phone'}},
      {entity_id: 'notify.offline', state: 'unavailable', attributes: {}},
      {entity_id: 'update.card', state: 'on', attributes: {}},
    ];
    throw new Error('Unexpected path');
  };
  adapter.ws = async (type) => {
    assert.equal(type, 'backup/agents/info');
    return {agents: [
      {agent_id: 'hassio.local', name: 'This system'},
      {agent_id: 'hassio.Backups', name: 'Backups'},
      {agent_id: 'cloud.cloud', name: 'cloud'},
    ]};
  };
  const options = await adapter.settingsOptions();
  assert.equal(options.defaultMount, 'Backups');
  assert.deepEqual(options.destinations, [
    {value: 'Backups', label: 'Backups', disabled: false},
    {value: 'External', label: 'External', disabled: true},
  ]);
  assert.deepEqual(options.otherDestinations, [{label: 'Home Assistant Cloud'}]);
  assert.deepEqual(options.notifications.map(({value, label}) => [value, label]), [
    ['notify.mobile_app_phone', 'Mobile app · Phone'],
    ['notify.send_message', 'Send a notification message'],
  ]);
  assert.deepEqual(options.targets, [{value: 'notify.phone', label: 'Phone'}]);
  assert.equal(options.storageIncomplete, false);
  assert.equal(options.notificationsIncomplete, false);
  adapter.ws = async () => { throw new Error('Backup agents unavailable'); };
  const partial = await adapter.settingsOptions();
  assert.equal(partial.storageIncomplete, true);
  assert.deepEqual(partial.destinations, options.destinations);
  assert.deepEqual(partial.notifications, options.notifications);
});

test('alert calls exactly one destination for the bell, a device action, or a notify entity', async () => {
  const adapter = fixture();
  const alert = {id: 'test', message: 'Hello'};
  await adapter.notify({...alert}, {notifyAction: '', notifyTarget: ''});
  await adapter.notify({...alert}, {notifyAction: 'notify.mobile_app_phone', notifyTarget: ''});
  await adapter.notify({...alert}, {notifyAction: 'notify.send_message', notifyTarget: 'notify.phone'});
  assert.deepEqual(adapter.calls, [
    ['/core/api/services/persistent_notification/create', {
      title: 'Update Center', message: 'Hello', notification_id: 'update_center_test',
    }],
    ['/core/api/services/notify/mobile_app_phone', {title: 'Update Center', message: 'Hello'}],
    ['/core/api/services/notify/send_message', {title: 'Update Center', message: 'Hello', entity_id: 'notify.phone'}],
  ]);
});

test('explicit local backup selection verifies the Supervisor null locality', async () => {
  const adapter = fixture();
  const result = {slug: 'archive', location: null, locations: [null]};
  adapter.request = async (path) => {
    assert.equal(path, '/backups/archive/info?location=.local');
    return result;
  };
  assert.deepEqual(await adapter.findBackup('archive', '', '.local'), result);
  result.location = 'Backups';
  result.locations = ['Backups'];
  assert.equal(await adapter.findBackup('archive', '', '.local'), null);
});

test('restart verification can recover after Supervisor removes the job', async () => {
  const adapter = fixture();
  const requestedAt = Date.parse('2026-01-05T06:07:30.000+00:00');
  let ready = false;
  let logs = '2026-01-05 06:07:25.000+00:00 INFO (MainThread) [supervisor.docker.manager] Restarting homeassistant';
  let logReads = 0;
  adapter.coreReady = async () => ready;
  adapter.request = async (path, body, options) => {
    if (path === '/jobs/info') return {jobs: []};
    assert.equal(path, '/supervisor/logs?lines=800&no_colors');
    assert.equal(options.raw, true);
    logReads++;
    return logs;
  };
  assert.equal(await adapter.coreRestartFinished(requestedAt), false);
  assert.equal(logReads, 0);
  ready = true;
  assert.equal(await adapter.coreRestartFinished(requestedAt), false);
  logs += '\n2026-01-05 06:07:35.000+00:00 INFO (MainThread) [supervisor.docker.manager] Restarting homeassistant';
  assert.equal(await adapter.coreRestartFinished(requestedAt), true);
});
