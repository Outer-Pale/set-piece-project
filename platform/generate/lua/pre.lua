-- Generated into kong/kong.yaml by platform/generate/kong.ts. pre-function, access phase.
-- Runs first (priority 1000000): pass on only the request headers a service may read (design-checkpoint 4.6:
-- every identity, forwarded-identity and x-chassis-* header the client could have forged goes; skeleton review M1:
-- a list of names to drop can never be complete), then keep the bearer token for the edge-auth call in post-function.
local keep = {
  ["accept"] = true,
  ["accept-encoding"] = true,
  ["accept-language"] = true,
  ["content-type"] = true,
  ["content-length"] = true,
  ["content-encoding"] = true,
  ["transfer-encoding"] = true,
  ["expect"] = true,
  ["host"] = true,
  ["user-agent"] = true,
  ["if-match"] = true,
  ["if-none-match"] = true,
  ["idempotency-key"] = true,
  ["traceparent"] = true,
  ["tracestate"] = true,
}

-- One shape for every refusal (ADR 0023; skeleton review L4): a chassis Problem with the path the client asked for.
local function problem(status, code, title)
  local path = string.gsub(kong.request.get_path(), '[%c"\\]', "")
  return kong.response.exit(status, '{"type":"https://outer-pale.github.io/set-piece-project/problems/' .. code
    .. '","title":"' .. title .. '","status":' .. status .. ',"code":"' .. code .. '","retryable":false,"instance":"'
    .. path .. '"}', { ["Content-Type"] = "application/problem+json" })
end

kong.ctx.shared.chassis_authorization = kong.request.get_header("authorization")

-- get_headers() alone stops at 100 headers, so a forged header after the 100th would be kept.
-- Read up to the PDK's maximum and refuse a request with more than that.
local headers, err = kong.request.get_headers(1000)
if err == "truncated" then
  return problem(431, "request-header-fields-too-large", "Request Header Fields Too Large")
end

-- Kong removes every request header the client's Connection header names, after the plugins have run, so a client could
-- strip the headers post-function sets (skeleton review L2). Only the two plain values pass.
local connection = headers["connection"]
if type(connection) == "table" then connection = table.concat(connection, ",") end
for token in string.gmatch(string.lower(connection or ""), "[^,%s]+") do
  if token ~= "keep-alive" and token ~= "close" then
    return problem(400, "bad-request", "Bad Request")
  end
end

for name, _ in pairs(headers) do
  if not keep[string.lower((string.gsub(name, "_", "-")))] then
    kong.service.request.clear_header(name)
  end
end

-- Kong builds the upstream X-Forwarded-For from the client's value before plugins run, so clearing the header does not
-- reach it: set the variable Kong sends to the address that connected (K-1 d; Phase 1 research C1).
ngx.var.upstream_x_forwarded_for = ngx.var.remote_addr
