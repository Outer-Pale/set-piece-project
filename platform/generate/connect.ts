import type { Declarations } from './inputs.ts';
import { dbName } from './db-name.ts';

/** A name the generator refuses to build a connector for (E7-W-10, D-13, D-17). */
export class ReservedNameError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReservedNameError';
  }
}

const SERVICE_NAME = /^[a-z][a-z0-9-]*$/;

/** Every `ce_*` column the router maps to a header, with no whitespace around the commas (RESEARCH Pitfall 5, DBZ-7142). */
const PLACEMENT = [
  'id:header:ce_id',
  'type:header:ce_type',
  'ce_subject:header',
  'ce_time:header',
  'ce_dataschema:header',
  'ce_tenantid:header',
  'ce_aggregateversion:header',
  'ce_correlationid:header',
  'ce_causationid:header',
  'ce_traceparent:header',
  'ce_authtype:header',
  'ce_authid:header',
  'ce_authclaims:header',
  'ce_specversion:header',
].join(',');

/** Names hold only [a-z0-9-], so only dots (never present in a valid name) need escaping. */
const lit = (s: string): string => s.replaceAll('.', '\\.');

/** The isMine pattern: only this service's own ev., audit., declared cmd. and heartbeat topics. */
export function isMinePattern(service: string, commandTargets: readonly string[]): string {
  const svc = lit(service);
  const alts = [`ev\\.${svc}\\..+`, `audit\\.${svc}`];
  if (commandTargets.length > 0) alts.push(`cmd\\.(${[...commandTargets].sort().map(lit).join('|')})`);
  alts.push(`__debezium-heartbeat\\.cdc\\.${svc}`);
  return `^(${alts.join('|')})$`;
}

/** The generated Debezium connector for one service (design-checkpoint 4.2, with both 26 Nov errata and the 12 Dec value erratum). */
export function buildConnector(d: Declarations): Record<string, string> {
  const svc = d.service.name;
  if (!SERVICE_NAME.test(svc)) {
    throw new ReservedNameError(`service.name "${svc}" must match ${SERVICE_NAME.source}`);
  }
  if (svc === 'problems') throw new ReservedNameError('service.name "problems" is reserved (D-13)');
  const events = d.events;
  if (events === undefined) throw new Error(`service ${svc} declares no events; no connector to build`);
  // The outbox is a table in the service's own database, and the connector signs in as its <db>_cdc role.
  if (!d.database) throw new Error(`service ${svc} declares events but no database; the outbox needs one`);
  for (const a of events.aggregates) {
    if (a === 'audit') throw new ReservedNameError('events.aggregates: "audit" is reserved (E7-W-10)');
  }
  const db = dbName(svc);
  const svcRe = lit(svc);
  return {
    'connector.class': 'io.debezium.connector.postgresql.PostgresConnector',
    'plugin.name': 'pgoutput',
    'database.hostname': 'postgres',
    'database.dbname': db,
    'database.user': `${db}_cdc`,
    'database.password': `\${dir:/run/secrets:${db}_cdc}`,
    'key.converter': 'org.apache.kafka.connect.storage.StringConverter',
    // The payload passes through as the jsonb text the publisher validated: expanding it made Debezium infer a schema
    // and rewrite nulls, empty arrays and mixed arrays (skeleton review 03-07). The heartbeat topic's value is unread.
    'value.converter': 'org.apache.kafka.connect.storage.StringConverter',
    'errors.tolerance': 'none',
    'heartbeat.interval.ms': '60000',
    'heartbeat.action.query':
      'insert into chassis_heartbeat (id, at) values (1, now()) on conflict (id) do update set at = now()',
    'topic.prefix': `cdc.${svc}`,
    'slot.name': `cdc_${db}`,
    'publication.name': 'chassis_outbox_pub',
    'publication.autocreate.mode': 'disabled',
    'table.include.list': 'public.chassis_outbox,public.chassis_heartbeat',
    'snapshot.mode': 'initial',
    'snapshot.select.statement.overrides': 'public.chassis_outbox',
    'snapshot.select.statement.overrides.public.chassis_outbox': 'select * from public.chassis_outbox order by seq',
    'tombstones.on.delete': 'false',
    predicates: 'isOutbox,isMine',
    'predicates.isOutbox.type': 'org.apache.kafka.connect.transforms.predicates.TopicNameMatches',
    'predicates.isOutbox.pattern': `cdc\\.${svcRe}\\.public\\.chassis_outbox`,
    'predicates.isMine.type': 'org.apache.kafka.connect.transforms.predicates.TopicNameMatches',
    'predicates.isMine.pattern': isMinePattern(svc, events.commandTargets),
    transforms: 'outbox,allow,dropSource,source,ctype',
    'transforms.outbox.type': 'io.debezium.transforms.outbox.EventRouter',
    'transforms.outbox.predicate': 'isOutbox',
    'transforms.outbox.route.by.field': 'topic',
    'transforms.outbox.route.topic.replacement': '${routedByValue}',
    'transforms.outbox.table.field.event.key': 'aggregateid',
    'transforms.outbox.table.expand.json.payload': 'false',
    'transforms.outbox.table.fields.additional.placement': PLACEMENT,
    'transforms.allow.type': 'org.apache.kafka.connect.transforms.Filter',
    'transforms.allow.predicate': 'isMine',
    'transforms.allow.negate': 'true',
    'transforms.dropSource.type': 'org.apache.kafka.connect.transforms.DropHeaders',
    'transforms.dropSource.headers': 'ce_source',
    'transforms.source.type': 'org.apache.kafka.connect.transforms.InsertHeader',
    'transforms.source.header': 'ce_source',
    'transforms.source.value.literal': svc,
    'transforms.ctype.type': 'org.apache.kafka.connect.transforms.InsertHeader',
    'transforms.ctype.header': 'content-type',
    'transforms.ctype.value.literal': 'application/json',
  };
}
