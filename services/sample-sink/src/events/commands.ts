/**
 * The one command this test-only service receives (D-29). Its name is permanent in this service's contract.
 * `sample` sends it on `cmd.sample-sink`; the schema is validated before the sender's insert (E7-W-7).
 */
export const recordCommand = {
  type: "sample-sink.record.v1",
  major: 1,
  rev: 1,
  schema: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: { exampleId: { type: "string", format: "uuid" }, note: { type: "string" } },
    required: ["exampleId", "note"],
  },
};

/** The only service whose commands this one accepts (E7-C-6). The generator writes it to platform/index.json. */
export const COMMAND_SENDERS = ["sample"] as const;
