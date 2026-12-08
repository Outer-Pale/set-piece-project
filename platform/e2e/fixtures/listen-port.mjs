// Test only: both services listen on 8080 (the container port), so two processes on one machine would collide.
// This preload, passed with --import, moves a listen on 8080 to the port in E2E_PORT. No service code changes.
import net from "node:net";

const port = Number(process.env["E2E_PORT"]);
const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function (...args) {
  const first = args[0];
  if (port && first && typeof first === "object" && first.port === 8080) args[0] = { ...first, port, host: "127.0.0.1" };
  return listen.apply(this, args);
};
