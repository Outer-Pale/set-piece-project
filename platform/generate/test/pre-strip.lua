-- Runs platform/generate/lua/pre.lua against a stub `kong` and checks which client headers it clears
-- (design-checkpoint §4.6, skeleton review M1). Run in the Kong image: luajit pre-strip.lua <path to pre.lua>. Exits 1 on a failure.
local sent = {
  ["Authorization"] = "Bearer t",
  ["Cookie"] = "session=forged",
  ["X-Consumer-Id"] = "forged",
  ["x-chassis-internal-token"] = "forged",
  ["X-Chassis-Foo"] = "forged",
  ["x_chassis_budget_ms"] = "0",
  ["Accept"] = "application/json",
  ["x-chassisfoo"] = "forged",
  ["X-Forwarded-For"] = "1.2.3.4",
  ["Forwarded"] = "for=6.6.6.6",
  ["x-user-id"] = "forged",
  ["X-Tenant-Id"] = "forged",
  ["X-Forwarded-Client-Cert"] = "forged",
  ["If-Match"] = '"1"',
  ["Idempotency-Key"] = "k",
  ["traceparent"] = "00-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-bbbbbbbbbbbbbbbb-01",
  ["Content-Type"] = "application/json",
}
local cleared = {}
local order
kong = {
  ctx = { shared = {} },
  request = {
    get_path = function() return "/v1/examples" end,
    get_header = function(name)
      for k, v in pairs(sent) do
        if string.lower(k) == name then return v end
      end
    end,
    -- Like ngx.req.get_headers: at most max (default 100) headers, in arrival order (`order`, if set).
    get_headers = function(max)
      max = max or 100
      local names = order or {}
      if not order then for k in pairs(sent) do names[#names + 1] = k end end
      if #names <= max then return sent end
      local out = {}
      for i = 1, max do out[names[i]] = sent[names[i]] end
      return out, "truncated"
    end,
  },
  service = { request = { clear_header = function(name) cleared[name] = true end } },
  response = { exit = function(status) return status end },
}
ngx = { var = { remote_addr = "203.0.113.9" } }

assert(loadfile(arg[1]))()
assert(kong.ctx.shared.chassis_authorization == "Bearer t", "pre.lua must keep the bearer token for post-function")

local want = {
  ["Authorization"] = true, ["Cookie"] = true, ["X-Consumer-Id"] = true,
  ["x-chassis-internal-token"] = true, ["X-Chassis-Foo"] = true, ["x_chassis_budget_ms"] = true,
  ["x-chassisfoo"] = true, ["X-Forwarded-For"] = true, ["Forwarded"] = true, ["x-user-id"] = true, ["X-Tenant-Id"] = true,
  ["X-Forwarded-Client-Cert"] = true,
  ["Accept"] = false, ["If-Match"] = false, ["Idempotency-Key"] = false, ["traceparent"] = false, ["Content-Type"] = false,
}
local failed = false
for name, w in pairs(want) do
  if (cleared[name] or false) ~= w then
    print(string.format("FAIL %s: cleared=%s, want %s", name, tostring(cleared[name] or false), tostring(w)))
    failed = true
  end
end
if ngx.var.upstream_x_forwarded_for ~= "203.0.113.9" then
  print("FAIL upstream X-Forwarded-For: " .. tostring(ngx.var.upstream_x_forwarded_for) .. ", want the connecting address")
  failed = true
end
-- More headers than get_headers() returns by default: the forged one at the end must still be cleared
-- (or, past the PDK maximum, the request refused), never passed on.
local function filled(n)
  sent, order = {}, {}
  for i = 1, n do sent["x-filler-" .. i] = "1"; order[i] = "x-filler-" .. i end
  sent["x-chassis-late"] = "forged"; order[n + 1] = "x-chassis-late"
end
cleared = {}
filled(150)
local status = assert(loadfile(arg[1]))()
if not cleared["x-chassis-late"] then
  print("FAIL x-chassis-late after 150 headers: not cleared")
  failed = true
end
filled(1000)
status = assert(loadfile(arg[1]))()
if status ~= 431 then
  print("FAIL more than 1000 headers: status " .. tostring(status) .. ", want 431")
  failed = true
end

if failed then os.exit(1) end
print("ok: pre.lua passes on only the allowed headers and sets X-Forwarded-For to the connecting address")
