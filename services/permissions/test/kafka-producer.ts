import { randomUUID } from "node:crypto";
import { GRANT_COMMAND } from "@outer-pale/chassis-authz";
import { buildHeaders, ceDataschema, type Envelope } from "@outer-pale/chassis-events";
import type { TestKafka } from "@outer-pale/chassis-testing";

/**
 * Test helpers for records on cmd.permissions. The service may not import a Kafka client (the shared ESLint config bans
 * it), so a record is written with the broker's own console producer inside the test container: one line of
 * `headers <TAB> key <TAB> value`, passed base64-encoded so no shell quoting touches the JSON.
 */

/** The envelope of a grant command as the sender's connector delivers it: `ce_source` is the stamped sender. */
export function grantEnvelope(opts: { source: string; tenant: string; person: string; claims?: Record<string, unknown> }): Envelope {
  return {
    id: randomUUID(),
    source: opts.source,
    type: GRANT_COMMAND,
    specversion: "1.0",
    subject: opts.person,
    time: new Date().toISOString(),
    dataschema: ceDataschema("https://outer-pale.github.io/set-piece-project", opts.source, GRANT_COMMAND, 1),
    tenantid: opts.tenant,
    aggregateversion: 1,
    correlationid: randomUUID(),
    authtype: "app_user",
    authid: opts.person,
    authclaims: JSON.stringify(opts.claims ?? { client_id: "setpiece-web" }),
  };
}

// The console producer splits on these with Java's String.split, a regex: "|" would match between every character.
const HEADER_SEPARATOR = ";";
const HEADER_KEY_SEPARATOR = "~";

/** Writes one record with the given headers, key and JSON body to `topic`, through the broker's console producer. */
export async function produce(kafka: TestKafka, topic: string, key: string, envelope: Envelope, data: unknown): Promise<void> {
  const headers = Object.entries(buildHeaders(envelope)).map(([k, v]) => {
    if (v.includes(HEADER_SEPARATOR) || v.includes("\t") || v.includes("\n")) throw new Error(`header ${k} holds a separator`);
    return `${k}${HEADER_KEY_SEPARATOR}${v}`;
  });
  const line = `${headers.join(HEADER_SEPARATOR)}\t${key}\t${JSON.stringify(data)}\n`;
  const encoded = Buffer.from(line, "utf8").toString("base64");
  await kafka.exec([
    "sh",
    "-c",
    `echo ${encoded} | base64 -d | /opt/kafka/bin/kafka-console-producer.sh --bootstrap-server localhost:9094 --topic ${topic} ` +
      `--property parse.key=true --property parse.headers=true ` +
      `--property 'headers.separator=${HEADER_SEPARATOR}' --property 'headers.key.separator=${HEADER_KEY_SEPARATOR}'`,
  ]);
}
