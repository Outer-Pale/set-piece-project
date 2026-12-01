import { existsSync } from "node:fs";

/**
 * The test-only audit type and command that `sample` writes when `testing.faults` is on (CONTEXT D-17, D-29).
 * Both names are permanent in the contracts: `sample.audit.fixture.v1` in sample's, `sample-sink.record.v1` in sample-sink's.
 */
export const FIXTURE_ACTION = "fixture";
export const FIXTURE_AUDIT_TYPE = "sample.audit.fixture.v1";

/** What the audit record says: which example the fixture path wrote for. */
export const fixtureAudit = {
  type: FIXTURE_AUDIT_TYPE,
  major: 1,
  rev: 1,
  schema: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: { exampleId: { type: "string" } },
    required: ["exampleId"],
  },
};

export const SINK = "sample-sink";
/** The command type, owned by sample-sink; the schema it is checked against comes from sample-sink's contract package. */
export const RECORD_COMMAND_TYPE = "sample-sink.record.v1";

/**
 * sample-sink's contract schemas, from the workspace package `@outer-pale/sample-sink-contract` (ADR 0002: schemas only, never
 * sample-sink's source). The image carries a copy at /app/contracts, as it does for sample's own.
 */
const inImage = new URL("../../contracts/sample-sink/schemas", import.meta.url).pathname;
export const sinkSchemasDir = existsSync(inImage)
  ? inImage
  : new URL("schemas", import.meta.resolve("@outer-pale/sample-sink-contract/package.json")).pathname;
