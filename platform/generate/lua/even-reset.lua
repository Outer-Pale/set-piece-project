-- Generated into kong/kong.yaml by platform/generate/kong.ts. post-function, access phase, on Keycloak's login-actions.
-- Plan 1.5: Keycloak sends the password-reset email before it answers, so a real account answers later than an unknown
-- one, by up to the mail server's timeout. Every answer to that form is held until the same moment instead. A plugin
-- can't wait once Kong has started to answer, so this makes the call to Keycloak itself.
local ANSWER_AFTER_S = __ANSWER_AFTER_S__
local AT_ONCE = __AT_ONCE__ -- in each Kong worker
local RESET_PATH = "/realms/setpiece/login-actions/reset-credentials"
local waiting = 0

-- Kong keeps the function this returns, so waiting lasts from one request to the next.
return function()
  if kong.request.get_method() ~= "POST" or not string.find(kong.request.get_path(), "reset-credentials", 1, true) then
    return
  end

  ngx.update_time()
  local answer_at = ngx.now() + ANSWER_AFTER_S

  local function refuse(status, code, title)
    return kong.response.exit(status, '{"type":"https://outer-pale.github.io/set-piece-project/problems/' .. code
      .. '","title":"' .. title .. '","status":' .. status .. ',"code":"' .. code .. '","retryable":' .. tostring(status == 503)
      .. '}', { ["Content-Type"] = "application/problem+json" })
  end

  -- get_path() is decoded, so it can hold a line break that would write headers, or a second request, into the call below.
  -- Only the form's one path is called, by the constant; any other spelling of it is refused rather than let past the wait.
  if kong.request.get_path() ~= RESET_PATH then return refuse(404, "not-found", "Not Found") end

  -- The form is one short field. Kong can't read a body it had to write to disk, and answers nil.
  local body = kong.request.get_raw_body()
  if not body then return refuse(413, "payload-too-large", "Payload Too Large") end

  -- Kong's rate limit counts a request only after letting it by, so a burst gets past it. This cap can't be passed. A place is
  -- held until the answer, not only for the call, so that a full house doesn't show which names were slow.
  if waiting >= AT_ONCE then return refuse(503, "unavailable", "Service Unavailable") end
  waiting = waiting + 1

  -- What Kong itself would send: the client's headers, less the ones that belong to its connection, and Kong's own
  -- account of who is asking. Lower-case names, as get_headers gives them, so that Kong's values replace the client's.
  local headers = kong.request.get_headers(1000)
  for _, name in ipairs({ "connection", "keep-alive", "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade",
    "expect", "content-length", "host" }) do
    headers[name] = nil
  end
  headers["x-real-ip"] = ngx.var.remote_addr
  headers["x-forwarded-for"] = ngx.var.upstream_x_forwarded_for
  headers["x-forwarded-proto"] = ngx.var.upstream_x_forwarded_proto
  headers["x-forwarded-host"] = ngx.var.upstream_x_forwarded_host
  headers["x-forwarded-port"] = ngx.var.upstream_x_forwarded_port
  headers["x-forwarded-path"] = ngx.var.upstream_x_forwarded_path
  headers["x-forwarded-prefix"] = nil -- Kong sends one only where it strips a prefix; this route doesn't

  local httpc = require("resty.http").new()
  httpc:set_timeouts(5000, 5000, 60000)
  local query = kong.request.get_raw_query()
  local ok, res, err = pcall(httpc.request_uri, httpc, "http://keycloak:8080" .. RESET_PATH
    .. (query ~= "" and "?" .. query or ""), { method = "POST", body = body, headers = headers })

  ngx.update_time()
  local wait = answer_at - ngx.now()
  if wait > 0 then
    ngx.sleep(wait)
  else
    kong.log.warn("a password reset took ", ANSWER_AFTER_S - wait, " s, longer than the ", ANSWER_AFTER_S, " s every answer waits")
  end

  waiting = waiting - 1

  if not ok or not res then
    kong.log.err("password reset: Keycloak did not answer: ", err or res)
    return refuse(503, "unavailable", "Service Unavailable")
  end
  for _, name in ipairs({ "Connection", "Keep-Alive", "Transfer-Encoding", "Content-Length" }) do
    res.headers[name] = nil
  end
  return kong.response.exit(res.status, res.body, res.headers)
end
