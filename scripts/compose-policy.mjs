// Fitness function for ADRs 0003, 0013, 0026 and 0029: checks a Compose project against the host rules.
// Run from the repo root: node scripts/compose-policy.mjs <compose-file> [--budget-gib 12] [--digests]
// --digests is for a release: every image must be pinned by digest, not only by a version tag.
// It reads the resolved project from `docker compose config`, with every profile on, so anchors,
// overrides and profile-only services are all checked.
// What the Compose file cannot be trusted to say about itself lives in policy.json beside it:
//   { "networks":      { "<service>": ["<network>", ...] },   every service, exactly
//     "oneShots":      ["<service>", ...],                    the only services allowed restart: "no"
//     "capabilities":  { "<service>": ["CHOWN", ...] },       what may be added back after dropping all
//     "stateless":     ["<service>", ...],                    uses a database image for its tools only
//     "largeLimits":   ["<service>", ...],                    may have a memory limit above 1.5 GiB
//     "envSecrets":    { "<service>": { "<VAR>": "<reason>" } },
//     "sharedSecrets": { "<file>": ["<service>", ...] },      a secret file more than one service may read
//     "hostMounts":    { "<service>": ["<host path>", ...] }, host paths outside the project, read-only only
//     "loopbackPorts": ["<service>", ...],                    may publish a port on 127.0.0.1 for the operator
//     "adminNetwork":  ["<service>", ...],                    on the admin network without a database or broker image
//     "migrations":    ["<service>", ...] }                   the only containers given an owner role's credential
// The policy file is reviewed with the change. The check catches drift between the two files and
// everything that needs no list at all; it cannot catch a deliberate edit of both. Its tests of
// names, images and commands are patterns: they catch common mistakes, not a determined author.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';

const GIB = 1024 ** 3;
// A secret word anywhere in a variable's name, or one of the short forms at its end.
const SECRET_NAME = /PASSWORD|PASSWD|PASSPHRASE|SECRET|TOKEN|CREDENTIAL|JAAS_CONFIG|(_PWD|(^|_)(PG)?PASS|KEYS?(_PEM)?|_PEM)$/i;
// A password written into a value: in an address, after "password=" wherever it stands, or as a flag.
const SECRET_VALUE = /:\/\/[^/\s:@]+:[^@\s]+@|password\s*=\s*[^\s$]|--[a-z-]*(password|secret|token)[= ]|authorization\s*[=:]\s*\S|\bbearer\s+\S/i;
// The only service allowed to publish a port, and the container ports it may publish.
const GATEWAY = 'kong';
const GATEWAY_PORTS = new Set([80, 443, 8000, 8443]);
const ONE_SHOT_LIMIT = GIB;
const ORDINARY_LIMIT = 1.5 * GIB;
// Only databases, brokers and change-data capture may be on the admin network (ADR 0029, R-29.1).
const ADMIN_NETWORK = /(^|_)admin$/;
// The identity network holds Keycloak, its database, the gateway and edge-auth, and nothing else (ADR 0014, R-14.4).
const IDENTITY_NETWORK = /(^|_)identity$/;
const IDENTITY_REPOSITORIES = new Set(['postgres', 'kong', 'quay.io/keycloak/keycloak']);
// Exact image repositories, not a pattern: "kafka-ui" and "postgres-exporter" are neither a broker nor a database.
const ADMIN_REPOSITORIES = new Set(['postgres', 'apache/kafka', 'quay.io/debezium/connect']);
// Only a database or a broker may be on the admin network and the platform network at once.
const BOTH_NETWORKS_REPOSITORIES = new Set(['postgres', 'apache/kafka']);
const PLATFORM_NETWORK = /(^|_)platform$/;
// "docker.io/library/mongo" and "mongo" are one repository.
const repository = (image) => image.split('@')[0].replace(/:[^/:]+$/, '').replace(/^(index\.)?docker\.io\//, '').replace(/^library\//, '');
// Where each stateful product keeps its data. A named volume mounted anywhere else protects nothing.
const DATA_FOLDER = { postgres: '/var/lib/postgresql', 'apache/kafka': '/var/lib/kafka', mongo: '/data/db' };
const SECRET_CONFIG = /(password|passwd|secret|token|credential|private)/i;
// Images that run on a JVM, which has to be told to exit when it runs out of memory (R-03.7).
const JVM_REPOSITORIES = new Set(['apache/kafka', 'quay.io/debezium/connect', 'quay.io/keycloak/keycloak']);
// Images that hold state and so need a named volume. A platform service says so with the label policy.stateful.
const STATEFUL_IMAGE = /postgres|kafka|mongo|otel-lgtm|minio|garage|seaweedfs|mysql|mariadb|redis|victoria|prometheus|loki|tempo|clickhouse/i;
// A health check that cannot fail is not a health check.
// It catches the common ways of writing a check that always passes, not every one.
const TRIVIAL_CHECK = /^((\/\S*\/)?true\b.*|:|exit 0|echo( .*)?|sleep [\d.]+|(test|\[) \d+( \])?)$|\|\|\s*((\/\S*\/)?true|:|exit 0)\s*$/;
// The command a health check really runs: without a shell wrapped round it, quotes, or a trailing semicolon.
const bareCommand = (test) => (test ?? []).slice(1).join(' ').trim().replace(/^(\/\S*\/)?(ba)?sh -c\s+/, '').replace(/^["']|["']$/g, '').replace(/[;\s]+$/, '');
const CONNECTOR_SECRET_KEY = /password|jaas\.config|secret|token/i;
// Host paths that are the Docker API, or hold it. Never mountable, listed or not.
const DOCKER_API = /docker\.sock|^\/(var\/)?run\/?$/;
const LOOPBACK = new Set(['127.0.0.1', '::1']);

// Two files holding the same secret are one credential, whatever they are called and however they end.
// A file that is not there, as in CI where secrets are made on the host (ADR 0028, R-28.4), is compared by path.
const digest = (file) => (existsSync(file) ? createHash('sha256').update(readFileSync(file, 'utf8').trim()).digest('hex') : file);

export function checkProject(project, budgetBytes, policy = {}, projectDir = process.cwd(), needDigests = false) {
  const problems = [];
  const hostMounts = policy.hostMounts ?? {};
  const loopbackPorts = new Set(policy.loopbackPorts ?? []);
  const missingSecrets = new Set();
  const expectedNetworks = policy.networks ?? {};
  const oneShots = new Set(policy.oneShots ?? []);
  const stateless = new Set(policy.stateless ?? []);
  const large = new Set(policy.largeLimits ?? []);
  const envSecrets = policy.envSecrets ?? {};
  const sharedSecrets = policy.sharedSecrets ?? {};
  const networkName = (key) => project.networks?.[key]?.name ?? key;
  const secretFile = (key) => project.secrets?.[key]?.file ?? key;
  const secretFiles = Object.values(project.secrets ?? {}).map((secret) => secret.file).filter(Boolean);
  const inside = (path) => resolve(path).startsWith(resolve(projectDir) + sep);
  const volumeUsers = new Map();
  // Two keys with one name are one volume.
  const volumeName = (key) => project.volumes?.[key]?.name ?? key;
  // A path is judged by where it really leads, so a link to the Docker socket is the Docker socket.
  const real = (path) => { try { return realpathSync(path); } catch { return path; } };
  let largestOneShot = 0;
  const folderWriters = new Map();
  // The admin network is known by its key or by its name, so renaming one of them does not hide it.
  const isAdmin = (key) => ADMIN_NETWORK.test(key) || ADMIN_NETWORK.test(networkName(key));
  const isPlatform = (key) => PLATFORM_NETWORK.test(key) || PLATFORM_NETWORK.test(networkName(key));
  // A named volume that is really a host folder: driver_opts with a device.
  const deviceOf = (key) => project.volumes?.[key]?.driver_opts?.device;
  const secretUsers = new Map();
  let total = 0;

  for (const [name, service] of Object.entries(project.services ?? {})) {
    const fail = (rule, message) => problems.push(`${name}: [${rule}] ${message}`);
    const oneShot = service.restart === 'no';
    const allowedEnv = envSecrets[name] ?? {};
    if (oneShot && !oneShots.has(name)) fail('R-03.7', 'restart is "no" and the service is not listed as a one-shot');

    const limit = Number(service.mem_limit ?? service.deploy?.resources?.limits?.memory ?? 0);
    const copies = Number(service.scale ?? service.deploy?.replicas ?? 1);
    if (!limit) fail('R-03.2', 'no memory limit');
    else if (Number(service.memswap_limit ?? 0) !== limit) fail('R-03.2', 'memswap_limit is not equal to the memory limit, so the container can swap past it');
    if (oneShot && limit > ONE_SHOT_LIMIT) fail('R-03.2', 'a one-shot may have at most 1 GiB');
    if (!oneShot && limit > ORDINARY_LIMIT && !large.has(name)) fail('R-03.2', 'a memory limit above 1.5 GiB must be listed in policy.json');
    if (copies !== 1) fail('R-03.2', `runs ${copies} copies; the first release runs one of each`);
    if (!oneShot) total += limit * copies;
    else largestOneShot = Math.max(largestOneShot, limit);

    const test = service.healthcheck?.test;
    const noCheck = !test || test[0] === 'NONE' || service.healthcheck?.disable || TRIVIAL_CHECK.test(bareCommand(test));
    if (!oneShot && noCheck) fail('R-03.3', 'no health check that can fail');
    if (SECRET_VALUE.test((test ?? []).join(' '))) fail('R-13.3', 'a secret in the health check');
    if (!oneShot && !['unless-stopped', 'always'].includes(service.restart)) fail('R-03.7', 'restart policy must be unless-stopped or always');
    if (!service.logging?.options?.['max-size']) fail('R-03.10', 'log output is not rotated (logging.options.max-size)');

    const image = service.image ?? '';
    // The gateway is known by its name or by its image, so another name does not excuse it.
    const isGateway = name === GATEWAY || repository(image) === 'kong';
    const tag = /:([^/@]+)$/.exec(image.split('@')[0]);
    // A version starts with a digit, or with "v" and a digit. "stable-2" and "nightly-20261120" are not versions.
    const pinned = /@sha256:[0-9a-f]{64}$/.test(image) || (tag && /^v?\d/.test(tag[1]));
    if (!pinned) fail('R-03.8', `image "${image}" is not pinned to a version`);
    else if (needDigests && !/@sha256:[0-9a-f]{64}$/.test(image)) fail('R-28.17', `image "${image}" is not pinned by digest`);

    // Start order (R-03.3): wait for health, or for a one-shot to finish. The gateway waits for edge-auth alone.
    for (const [target, wait] of Object.entries(service.depends_on ?? {})) {
      const wanted = project.services?.[target]?.restart === 'no' ? 'service_completed_successfully' : 'service_healthy';
      if (wait?.condition !== wanted) fail('R-03.3', `waits for ${target} with ${wait?.condition ?? 'no condition'}, not ${wanted}`);
      if (isGateway && target !== 'edge-auth') fail('R-03.3', `the gateway waits for ${target}; it may wait for edge-auth only`);
    }
    if (isGateway && !('edge-auth' in (service.depends_on ?? {}))) fail('R-03.3', 'the gateway does not wait for edge-auth');

    if (service.privileged) fail('R-03.5', 'privileged container');
    if (service.network_mode && service.network_mode !== 'bridge') fail('R-03.5', `network_mode ${service.network_mode} takes the container out of its networks`);
    if (service.pid) fail('R-03.5', `pid ${service.pid} shares a process namespace`);
    if ((service.volumes_from ?? []).length > 0) fail('R-03.5', 'volumes_from takes another container\'s volumes');
    if ((service.devices ?? []).length > 0 || service.gpus || (service.deploy?.resources?.reservations?.devices ?? []).length > 0) fail('R-03.5', 'is given a host device');
    // A container answers to its own service name and to nothing else.
    if (service.hostname && service.hostname !== name) fail('R-03.5', `takes the host name ${service.hostname}`);
    if (service.container_name) fail('R-03.5', `takes the container name ${service.container_name}`);
    if ((service.links ?? []).length > 0 || (service.extra_hosts ?? []).length > 0 || Object.keys(service.extra_hosts ?? {}).length > 0) fail('R-03.5', 'adds names of its own with links or extra_hosts');
    for (const [network, settings] of Object.entries(service.networks ?? {})) {
      if ((settings?.aliases ?? []).length > 0) fail('R-03.5', `takes other names on the network ${network}: ${settings.aliases.join(', ')}`);
    }
    const jvmFlags = Object.values(service.environment ?? {}).map(String).join(' ');
    if (!oneShot && JVM_REPOSITORIES.has(repository(service.image ?? '')) && (!jvmFlags.includes('-XX:+ExitOnOutOfMemoryError') || jvmFlags.includes('-XX:-ExitOnOutOfMemoryError'))) {
      fail('R-03.7', 'runs on a JVM that is not told to exit when it runs out of memory');
    }
    if (service.ipc && service.ipc !== 'private' && service.ipc !== 'none') fail('R-03.5', `ipc ${service.ipc} shares memory outside the container`);
    if (service.userns_mode === 'host') fail('R-03.5', 'userns_mode host gives up the user namespace');
    if (service.uts === 'host' || service.cgroup === 'host') fail('R-03.5', 'shares a namespace of the host (uts or cgroup)');
    // A hook runs inside the container with whatever it asks for, so it is held to the same rules.
    for (const hook of [...(service.post_start ?? []), ...(service.pre_stop ?? [])]) {
      if (hook.privileged) fail('R-03.5', 'has a lifecycle hook that runs privileged');
      if (SECRET_VALUE.test([hook.command ?? []].flat().join(' ')) || Object.values(hook.environment ?? {}).some((value) => SECRET_VALUE.test(String(value)))) {
        fail('R-13.3', 'a secret in a lifecycle hook');
      }
    }
    if (service.oom_kill_disable) fail('R-03.2', 'oom_kill_disable lets the container pass its memory limit without being stopped');
    for (const option of service.security_opt ?? []) {
      if (/unconfined|label[:=]disable|no-new-privileges[:=]false/.test(option)) fail('R-03.5', `security_opt ${option} weakens the container's security profile`);
    }
    for (const config of service.configs ?? []) {
      const source = project.configs?.[config.source] ?? {};
      if (DOCKER_API.test(String(source.file ?? ''))) fail('R-03.5', `is given ${source.file} as a config, which is or holds the Docker socket`);
      if (SECRET_CONFIG.test(config.source) || SECRET_CONFIG.test(String(source.file ?? '')) || SECRET_CONFIG.test(String(source.environment ?? ''))) {
        fail('R-13.3', `config ${config.source} looks like a secret; a secret is mounted as a secret`);
      }
      // A config written out in the Compose file is read like any other value in it.
      if (SECRET_VALUE.test(String(source.content ?? ''))) fail('R-13.3', `config ${config.source} holds a secret in its content`);
      // A config's file is a host path like any other, and an owner's credential is one whatever it is mounted as.
      if (source.file && !inside(real(String(source.file)))) fail('R-03.5', `config ${config.source} comes from ${source.file}, a host path outside the project`);
      if (/owner/i.test(`${config.source} ${basename(String(source.file ?? ''))}`) && !(policy.migrations ?? []).includes(name)) {
        fail('R-29.4', `is given ${config.source}, an owner role's credential, and is not a listed migration container`);
      }
    }
    if (!(service.cap_drop ?? []).includes('ALL')) fail('R-03.5', 'does not drop all capabilities (cap_drop: [ALL])');
    const allowedCaps = new Set(policy.capabilities?.[name] ?? []);
    for (const cap of service.cap_add ?? []) {
      if (!allowedCaps.has(cap)) fail('R-03.5', `adds capability ${cap}, which is not listed for it`);
    }
    if (SECRET_VALUE.test([...(service.command ?? []), ...(service.entrypoint ?? [])].join(' '))) fail('R-13.3', 'a secret on the command line');

    let hasNamedVolume = false;
    // Kafka keeps its data where KAFKA_LOG_DIRS says, so that is the folder its volume has to hold.
    // Postgres keeps its data where PGDATA says, when that is set.
    const dataFolder = repository(image) === 'apache/kafka' ? String(service.environment?.KAFKA_LOG_DIRS ?? '/nowhere')
      : repository(image) === 'postgres' && service.environment?.PGDATA ? String(service.environment.PGDATA)
        : DATA_FOLDER[repository(image)];
    let dataOnVolume = !dataFolder;
    for (const volume of service.volumes ?? []) {
      const source = String(volume.source ?? '');
      // A named pipe, a cluster volume or an image mount is a way round every check below.
      if (!['volume', 'bind', 'tmpfs'].includes(volume.type)) fail('R-03.5', `has a mount of type ${volume.type}; only volume, bind and tmpfs are read here`);
      const device = volume.type === 'volume' ? deviceOf(source) : undefined;
      if (volume.type === 'volume' && source && !device) {
        hasNamedVolume = true;
        const target = String(volume.target ?? '');
        // The volume has to be the data folder or a folder above it. One beside or below it holds none of the data.
        const above = target.replace(/\/+$/, '');
        if (dataFolder && above && (dataFolder === above || dataFolder.startsWith(`${above}/`))) dataOnVolume = true;
        // A read-only mount by a listed one-shot, such as a backup, does not make a second owner (R-26.2).
        if (!(volume.read_only && oneShot)) volumeUsers.set(volumeName(source), new Set([...(volumeUsers.get(volumeName(source)) ?? []), name]));
      }
      if (volume.type === 'bind' || device) {
        // A device written as a relative path is a folder of the project.
        const raw = String(device ?? source);
        const path = real(device && !/^([\/\\]|[A-Za-z]:)/.test(raw) ? resolve(projectDir, raw) : raw);
        const listed = (hostMounts[name] ?? []).includes(raw);
        if (inside(path) && !volume.read_only) folderWriters.set(resolve(path), new Set([...(folderWriters.get(resolve(path)) ?? []), name]));
        if (DOCKER_API.test(raw) || DOCKER_API.test(path)) fail('R-03.5', `mounts ${raw}, which is or holds the Docker socket`);
        else if (!inside(path) && !listed) fail('R-03.5', `mounts ${path}, a host path outside the project`);
        else if (!inside(path) && !volume.read_only) fail('R-03.5', `mounts the listed host path ${path} for writing; it must be read-only`);
        else if (secretFiles.some((file) => resolve(file) === resolve(path) || resolve(file).startsWith(resolve(path) + sep))) {
          fail('R-13.3', `mounts ${basename(path)}, which is or holds a secret file, as an ordinary volume`);
        }
      }
    }
    const holdsState = STATEFUL_IMAGE.test(image.split('@')[0].split(':')[0]) || service.labels?.['policy.stateful'] === 'true';
    if (holdsState && !oneShot && !hasNamedVolume && !stateless.has(name)) fail('R-03.9', 'holds state but has no named volume');
    else if (holdsState && !oneShot && !dataOnVolume && !stateless.has(name)) fail('R-03.9', `has a named volume, but not at its data folder ${dataFolder}`);
    // A tmpfs at, above or under the data folder puts the data, or part of it, in memory.
    const tmpfsPaths = [...[service.tmpfs ?? []].flat(), ...(service.volumes ?? []).filter((v) => v.type === 'tmpfs').map((v) => v.target)].map((p) => String(p).split(':')[0].replace(/\/+$/, ''));
    for (const path of tmpfsPaths) {
      if (dataFolder && (path === dataFolder || path.startsWith(`${dataFolder}/`) || dataFolder.startsWith(`${path}/`))) fail('R-03.9', `has a tmpfs at ${path}, where its data folder ${dataFolder} is`);
    }

    for (const port of service.ports ?? []) {
      if (!isGateway && loopbackPorts.has(name) && LOOPBACK.has(port.host_ip)) continue;
      if (!isGateway) fail('R-03.8', `publishes port ${port.published}; only the gateway may publish a port, and a listed operator screen on loopback`);
      else if (!GATEWAY_PORTS.has(Number(port.target))) fail('R-06.2', `the gateway publishes container port ${port.target}, which is not a proxy port`);
    }
    if (isGateway && service.environment?.KONG_ADMIN_LISTEN !== 'off') fail('R-06.2', 'the gateway\'s admin interface is not switched off (KONG_ADMIN_LISTEN)');

    for (const [key, value] of Object.entries(service.environment ?? {})) {
      // A name ending in _FILE holds a path to a secret file, which is how a secret should arrive.
      // It is excused only when its value is such a path: "X_PASSWORD_FILE: hunter2" is still a secret.
      const pointsAtSecretFile = /_FILE$/i.test(key) && /^\/run\/secrets\//.test(String(value ?? ''));
      const secretLike = (SECRET_NAME.test(key) && !pointsAtSecretFile) || SECRET_VALUE.test(String(value ?? ''));
      if (secretLike && !(key in allowedEnv)) fail('R-13.3', `secret in the environment: ${key}; mount a file, or list it in policy.json with a reason`);
    }
    for (const key of Object.keys(allowedEnv)) {
      if (!(key in (service.environment ?? {}))) fail('R-13.6', `exception ${key} is listed but not used`);
    }

    const joined = Object.keys(service.networks ?? {}).map(networkName).sort();
    const expected = (expectedNetworks[name] ?? []).map(networkName).sort();
    const keys = Object.keys(service.networks ?? {});
    const onAdmin = keys.some(isAdmin);
    const listedForAdmin = (policy.adminNetwork ?? []).includes(name);
    // A container that only borrows a database image for its tools (policy.stateless) is not a database.
    // Nor is a short-lived container that runs a database image: it has to be listed for the admin network.
    const isAdminProduct = ADMIN_REPOSITORIES.has(repository(image)) && !stateless.has(name) && !oneShot;
    if (onAdmin && !isAdminProduct && !listedForAdmin) fail('R-29.1', 'is on the admin network and is not a database, a broker or change-data capture, nor listed for it');
    if (onAdmin && keys.some(isPlatform) && (!BOTH_NETWORKS_REPOSITORIES.has(repository(image)) || stateless.has(name) || oneShot)) {
      fail('R-29.1', 'is on both the platform and the admin network, and is not a database or a broker');
    }
    const onIdentity = keys.some((key) => IDENTITY_NETWORK.test(key) || IDENTITY_NETWORK.test(networkName(key)));
    // A short-lived container joins identity only as one of apply's steps,
    // which are known here by name and not by a list the generator could get wrong.
    const identityStep = oneShot && /^apply-/.test(name);
    // A container that only borrows a database image for its tools (policy.stateless) is not Postgres itself.
    if (onIdentity && !identityStep && name !== 'edge-auth' && (oneShot || stateless.has(name) || !IDENTITY_REPOSITORIES.has(repository(image)))) {
      fail('R-14.4', 'is on the identity network and is not the gateway, edge-auth, Keycloak, Postgres or a step of apply');
    }
    if (!(name in expectedNetworks)) fail('R-29.1', 'has no entry in policy.json networks');
    else if (joined.join(',') !== expected.join(',')) fail('R-29.1', `is on networks [${joined.join(', ')}], expected [${expected.join(', ')}]`);

    for (const secret of service.secrets ?? []) {
      const file = secretFile(secret.source);
      if (DOCKER_API.test(real(String(file))) || DOCKER_API.test(String(file))) fail('R-03.5', `is given ${file} as a secret, which is or holds the Docker socket`);
      // The password of a role that owns tables goes to a listed migration container, never to a service or a row-change job.
      if (/owner/i.test(`${secret.source} ${basename(String(file))}`) && !(policy.migrations ?? []).includes(name)) fail('R-29.4', `is given ${secret.source}, an owner role's credential, and is not a listed migration container`);
      const key = digest(file);
      if (!existsSync(file)) missingSecrets.add(basename(file));
      secretUsers.set(key, { file, users: new Set([...(secretUsers.get(key)?.users ?? []), name]) });
    }
  }

  // Two keys that resolve to one name are one network, whatever the policy file lists for each.
  const networkKeys = new Map();
  for (const key of Object.keys(project.networks ?? {})) networkKeys.set(networkName(key), [...(networkKeys.get(networkName(key)) ?? []), key]);
  for (const [resolved, keys] of networkKeys) {
    // Docker's own networks are not the project's: "host" is the host's network under another key.
    if (['host', 'bridge', 'none'].includes(resolved)) problems.push(`project: [R-03.5] network ${keys.join(' and ')} is Docker's own network "${resolved}", not one of the project's`);
    if (keys.length > 1) problems.push(`project: [R-29.1] networks ${keys.join(' and ')} are one network, ${resolved}`);
  }
  // A volume made outside the project is somebody else's data under another name.
  for (const [key, volume] of Object.entries(project.volumes ?? {})) {
    if (volume?.external && !(policy.externalVolumes ?? []).includes(key)) problems.push(`project: [R-03.5] volume ${key} is external; it must be listed in policy.json`);
  }
  for (const [volume, users] of volumeUsers) {
    if (users.size > 1) problems.push(`project: [R-26.2] volume ${volume} is mounted by more than one service: ${[...users].join(', ')}`);
  }
  for (const [folder, users] of folderWriters) {
    // A folder inside another one is written by whoever writes the outer one too.
    const all = new Set(users);
    for (const [other, others] of folderWriters) {
      if (other !== folder && folder.startsWith(other + sep)) others.forEach((user) => all.add(user));
    }
    if (all.size > 1) problems.push(`project: [R-26.2] folder ${basename(folder)} is mounted for writing by more than one service: ${[...all].join(', ')}`);
  }
  for (const { file, users } of secretUsers.values()) {
    const allowed = new Set(sharedSecrets[basename(file)] ?? []);
    if (users.size > 1 && ![...users].every((user) => allowed.has(user))) {
      problems.push(`project: [R-29.4] secret ${basename(file)} is given to more than one service: ${[...users].join(', ')}`);
    }
  }
  // Short-lived containers run one at a time beside the services, so the largest of them is counted (R-03.2).
  total += largestOneShot;
  if (total > budgetBytes) problems.push(`project: [R-03.2] memory limits add up to ${(total / GIB).toFixed(1)} GiB, over the ${(budgetBytes / GIB).toFixed(1)} GiB budget`);
  return { problems, total, missingSecrets: [...missingSecrets] };
}

// A connector file beside the Compose file must name a file for its password, never hold one (ADR 0013, R-13.8).
export function checkConnectors(dir) {
  return readdirSync(dir)
    .filter((name) => /\.json$/.test(name) && name !== 'policy.json' && /"database[.]password"|"connector\.class"/.test(readFileSync(join(dir, name), 'utf8')))
    .filter((name) => {
      // Every occurrence, because a repeated key keeps its last value. Any key that names a secret counts,
      // and so does a value with a password written inside it.
      const text = readFileSync(join(dir, name), 'utf8');
      const pairs = [...text.matchAll(/"([^"]+)"\s*:\s*"((?:[^"\\]|\\.)*)"/g)];
      // Every "database.password", whatever follows it: a number or a second copy is a password too.
      const passwords = [...text.matchAll(/"database\.password"\s*:\s*(\S{0,8})/g)];
      return passwords.length === 0 || passwords.some((match) => !match[1].startsWith('"${file:')) || pairs.some(([, key, value]) =>
        (CONNECTOR_SECRET_KEY.test(key) && !value.startsWith('${file:')) || /password\s*=\s*\\?"/i.test(value));
    })
    .map((name) => `${name}: [R-13.8] the connector holds a secret, or does not read its password from a file`);
}

function main() {
  const [file, ...rest] = process.argv.slice(2);
  if (!file) {
    console.error('usage: node scripts/compose-policy.mjs <compose-file> [--budget-gib 12]');
    process.exit(2);
  }
  const flag = rest.indexOf('--budget-gib');
  const budgetBytes = (flag >= 0 ? Number(rest[flag + 1]) : 12) * GIB;
  if (!(budgetBytes > 0)) {
    console.error('--budget-gib needs a number greater than zero');
    process.exit(2);
  }
  const needDigests = rest.includes('--digests');
  const project = JSON.parse(execFileSync('docker', ['compose', '-f', file, '--profile', '*', 'config', '--format', 'json'], { encoding: 'utf8' }));
  const policyFile = join(dirname(file), 'policy.json');
  const policy = existsSync(policyFile) ? JSON.parse(readFileSync(policyFile, 'utf8')) : {};
  const { problems, total, missingSecrets } = checkProject(project, budgetBytes, policy, dirname(resolve(file)), needDigests);
  problems.push(...checkConnectors(dirname(file)));
  if (problems.length > 0) {
    console.error(problems.join('\n'));
    console.error(`\n${problems.length} problem(s) in ${file}.`);
    process.exit(1);
  }
  console.log(`${Object.keys(project.services).length} services pass. Memory limits, with the largest short-lived container counted once, add up to ${(total / GIB).toFixed(2)} GiB of a ${(budgetBytes / GIB).toFixed(1)} GiB budget.`);
  if (missingSecrets.length > 0) {
    console.log(`Note: ${missingSecrets.length} secret file(s) are not here, so they were compared by name and not by content (R-29.4): ${missingSecrets.join(', ')}. Run again on the host after apply.`);
  }
}

if (process.argv[1]?.endsWith('compose-policy.mjs')) main();
