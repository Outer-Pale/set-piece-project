-- Generated into kong/kong.yaml by platform/generate/kong.ts. post-function, access phase.
-- Runs after rate-limiting (priority -1000), so a flood of bad tokens is limited before it
-- reaches edge-auth. ROUTE is the declared route template; edge-auth looks the route up in
-- its clients.json by this exact string.
local ROUTE = "__ROUTE__"
local http = require("resty.http")

local function jstr(s)
  s = string.gsub(s, '[%c"\\]', function(c)
    if c == '"' then return '\\"' end
    if c == "\\" then return "\\\\" end
    return string.format("\\u%04x", string.byte(c))
  end)
  return '"' .. s .. '"'
end

local body = '{"authorization":' .. jstr(kong.ctx.shared.chassis_authorization or "")
  .. ',"route":' .. jstr(ROUTE)
  .. ',"method":' .. jstr(kong.request.get_method())
  .. ',"path":' .. jstr(kong.request.get_path()) .. "}"

local httpc = http.new()
httpc:set_timeout(2000)
local res, err = httpc:request_uri("http://edge-auth:8080/v1/authorize", {
  method = "POST",
  body = body,
  headers = { ["Content-Type"] = "application/json" },
})

if not res then
  kong.log.err("edge-auth call failed: ", err)
  return kong.response.exit(503, '{"type":"about:blank","title":"Service Unavailable","status":503}',
    { ["Content-Type"] = "application/problem+json" })
end

if res.status ~= 200 then
  return kong.response.exit(res.status, res.body,
    { ["Content-Type"] = res.headers["Content-Type"] or "application/problem+json" })
end

local token = res.headers["x-chassis-internal-token"]
if not token then
  kong.log.err("edge-auth answered 200 without x-chassis-internal-token")
  return kong.response.exit(503, '{"type":"about:blank","title":"Service Unavailable","status":503}',
    { ["Content-Type"] = "application/problem+json" })
end

kong.service.request.set_header("Authorization", "Bearer " .. token)
kong.service.request.set_header("x-chassis-internal-token", token)
kong.service.request.set_header("x-chassis-correlation-id", res.headers["x-chassis-correlation-id"])
kong.service.request.set_header("x-chassis-budget-ms", res.headers["x-chassis-budget-ms"])
