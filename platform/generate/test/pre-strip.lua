-- Runs platform/generate/lua/pre.lua against a stub `kong` and checks which client headers it clears
-- (design-checkpoint §4.6). Run in the Kong image: luajit pre-strip.lua <path to pre.lua>. Exits 1 on a failure.
local sent = {
  ["Authorization"] = "Bearer t",
  ["Cookie"] = "session=forged",
  ["X-Consumer-Id"] = "forged",
  ["x-chassis-internal-token"] = "forged",
  ["X-Chassis-Foo"] = "forged",
  ["x_chassis_budget_ms"] = "0",
  ["Accept"] = "application/json",
  ["x-chassisfoo"] = "kept",
}
local cleared = {}
kong = {
  ctx = { shared = {} },
  request = {
    get_header = function(name)
      for k, v in pairs(sent) do
        if string.lower(k) == name then return v end
      end
    end,
    get_headers = function() return sent end,
  },
  service = { request = { clear_header = function(name) cleared[name] = true end } },
}

assert(loadfile(arg[1]))()
assert(kong.ctx.shared.chassis_authorization == "Bearer t", "pre.lua must keep the bearer token for post-function")

local want = {
  ["Authorization"] = true, ["Cookie"] = true, ["X-Consumer-Id"] = true,
  ["x-chassis-internal-token"] = true, ["X-Chassis-Foo"] = true, ["x_chassis_budget_ms"] = true,
  ["Accept"] = false, ["x-chassisfoo"] = false,
}
local failed = false
for name, w in pairs(want) do
  if (cleared[name] or false) ~= w then
    print(string.format("FAIL %s: cleared=%s, want %s", name, tostring(cleared[name] or false), tostring(w)))
    failed = true
  end
end
if failed then os.exit(1) end
print("ok: pre.lua clears identity and x-chassis-* headers and keeps the rest")
