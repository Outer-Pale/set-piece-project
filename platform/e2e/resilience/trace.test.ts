import { randomBytes, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { compose, person, startStack, TENANT_A, within } from "../authz/harness.ts";

const TRACE_MS = 120_000;

/** `service.name / span name` for every span in a Tempo trace body (v1 `batches` or v2 `trace.resourceSpans`). */
function spans(body: unknown): string[] {
  const out: string[] = [];
  const walk = (node: unknown, service: string): void => {
    if (Array.isArray(node)) return node.forEach((n) => walk(n, service));
    if (node === null || typeof node !== "object") return;
    const o = node as Record<string, unknown>;
    const attrs = (o.resource as { attributes?: { key: string; value: { stringValue?: string } }[] } | undefined)?.attributes;
    const name = attrs?.find((a) => a.key === "service.name")?.value.stringValue ?? service;
    for (const [k, v] of Object.entries(o)) {
      if (k === "spans" && Array.isArray(v)) for (const s of v) out.push(`${name} / ${(s as { name: string }).name}`);
      else walk(v, name);
    }
  };
  walk(body, "?");
  return out;
}

function trace(id: string): string[] {
  const r = compose(["exec", "-T", "otel-lgtm", "curl", "-sS", "-w", "\n%{http_code}", `http://localhost:3200/api/traces/${id}`]);
  const i = r.stdout.lastIndexOf("\n");
  return r.status === 0 && r.stdout.slice(i + 1).trim() === "200" ? spans(JSON.parse(r.stdout.slice(0, i))) : [];
}

function promCount(query: string): number {
  const r = compose(["exec", "-T", "otel-lgtm", "curl", "-sS", "-G", "http://localhost:9090/api/v1/query", "--data-urlencode", `query=${query}`]);
  if (r.status !== 0) return 0;
  return ((JSON.parse(r.stdout) as { data?: { result?: unknown[] } }).data?.result ?? []).length;
}

// ROADMAP Phase 6 SC-4 (OPS-01, plan 06-12): one trace follows a create from Kong through sample's HTTP handler and its
// outbox write, across Kafka, to the consumer that handles the event; and sample's request-duration metric is in
// Prometheus. The caller's traceparent is sampled (flag 01); Kong continues it (KONG_TRACING_SAMPLING_RATE 1.0, 06-07).
describe("resilience: one trace from Kong to the consumer", () => {
  it("trace-kong-to-consumer: Kong, sample's handler and the consumer's span share the caller's trace", async () => {
    const traceId = randomBytes(16).toString("hex");
    const s = await startStack();
    const made = await s.call(person(TENANT_A), "POST", "/v1/examples", "/v1/examples", {
      body: { name: `trace-${randomUUID()}` },
      headers: { "idempotency-key": randomUUID(), traceparent: `00-${traceId}-${randomBytes(8).toString("hex")}-01` },
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    let got: string[] = [];
    const complete = async () => {
      got = trace(traceId);
      return got.some((x) => x.startsWith("kong / ")) && got.some((x) => x.startsWith("sample / ")) && got.includes("sample / sample.example process");
    };
    expect(await within(TRACE_MS, complete), `trace ${traceId}: ${[...new Set(got)].join(", ") || "no spans"}`).toBe(true);
    console.log(`trace ${traceId}: ${[...new Set(got)].join(", ")}`);
  });

  it("request-duration-in-prometheus: sample's http.server.request.duration reaches Prometheus", async () => {
    const q = 'http_server_request_duration_seconds_count{service_name="sample"}';
    expect(await within(60_000, async () => promCount(q) > 0), q).toBe(true);
  });
});
