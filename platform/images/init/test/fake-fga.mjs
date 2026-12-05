// A fake `fga` CLI for fga-init.sh tests (plan 05-18). The test puts a wrapper named `fga` that runs this file on
// PATH. It parses `model write` flags, records the working directory and its contents, and POSTs the JSON model
// named by FAKE_FGA_MODEL_FILE to the stub, as the real CLI would after composing the module file.
// Run with no arguments (as the test runner does when it scans this directory) it does nothing.
import { readFileSync, readdirSync, appendFileSync } from 'node:fs';

const args = process.argv.slice(2);
if (args.length > 0) {
  const flags = {};
  for (let i = 2; i < args.length; i += 2) flags[args[i]] = args[i + 1];
  appendFileSync(
    process.env.FAKE_FGA_LOG,
    JSON.stringify({ cwd: process.cwd(), entries: readdirSync(process.cwd()), args }) + '\n',
  );
  if (args[0] !== 'model' || args[1] !== 'write') {
    console.error('fake fga: only model write is supported');
    process.exit(2);
  }
  const model = JSON.parse(readFileSync(process.env.FAKE_FGA_MODEL_FILE, 'utf8'));
  const res = await fetch(`${flags['--api-url']}/stores/${flags['--store-id']}/authorization-models`, {
    method: 'POST',
    headers: { authorization: `Bearer ${flags['--api-token']}`, 'content-type': 'application/json' },
    body: JSON.stringify(model),
  });
  if (!res.ok) {
    console.error(`fake fga: ${res.status}`);
    process.exit(1);
  }
  console.log(JSON.stringify({ authorization_model_id: (await res.json()).authorization_model_id }));
}
