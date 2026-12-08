-- Generated into kong/kong.yaml by platform/generate/kong.ts. pre-function, access phase.
-- Runs first (priority 1000000): strip every identity header the client could have forged,
-- then keep the bearer token for the edge-auth call in post-function.
local drop = {
  ["authorization"] = true,
  ["cookie"] = true,
  ["x-authenticated-userid"] = true,
  ["x-authenticated-scope"] = true,
  ["x-authenticated-groups"] = true,
  ["x-consumer-id"] = true,
  ["x-consumer-custom-id"] = true,
  ["x-consumer-username"] = true,
  ["x-credential-identifier"] = true,
  ["x-anonymous-consumer"] = true,
  ["x-forwarded-user"] = true,
  ["x-forwarded-email"] = true,
  ["x-forwarded-groups"] = true,
  ["x-forwarded-preferred-username"] = true,
  ["x-auth-request-user"] = true,
  ["x-auth-request-email"] = true,
  ["x-remote-user"] = true,
}

kong.ctx.shared.chassis_authorization = kong.request.get_header("authorization")

for name, _ in pairs(kong.request.get_headers()) do
  local lower = string.lower((string.gsub(name, "_", "-")))
  if drop[lower] or string.sub(lower, 1, 10) == "x-chassis-" then
    kong.service.request.clear_header(name)
  end
end
