"""The rewrites Coolify v4 makes to compose.coolify.yaml before it deploys (OP-465), for the coolify workflow:
  python3 .github/coolify-sim.py <compose file> <project>   rewrites the file in place; run in the resource's directory.
- its network, named after the project and external, on every service without network_mode (parsers-main.php);
- container_name <service>-<project>;
- env_file: only files committed in the repository, then Coolify's .env (withRepositoryEnvFiles in
  ApplicationDeploymentJob.php); the resource directory here holds only committed files and the .env;
- a short-syntax volume source that does not start with ./, /, ~ or .. becomes a named volume (sourceIsLocal).
It also fails where Coolify refuses the file: an environment value that starts with $ is read as a variable
reference, and what is in its braces must be a variable name (applicationParser, ValidationPatterns.php).
"""
import os
import re
import sys

import yaml



class Loader(yaml.SafeLoader):
    """YAML 1.2 booleans, as Compose reads them: `no` stays a string."""


Loader.yaml_implicit_resolvers = {k: [(t, r) for t, r in v if t != "tag:yaml.org,2002:bool"] for k, v in Loader.yaml_implicit_resolvers.items()}
Loader.add_implicit_resolver("tag:yaml.org,2002:bool", re.compile(r"^(?:true|false)$"), list("tf"))


class Dumper(yaml.SafeDumper):
    pass


Dumper.yaml_implicit_resolvers = Loader.yaml_implicit_resolvers

path, project = sys.argv[1], sys.argv[2]
doc = yaml.load(open(path), Loader=Loader)
top_volumes = doc.setdefault("volumes", {}) or {}
doc["volumes"] = top_volumes
for name, svc in doc["services"].items():
    env = svc.get("environment") or {}
    pairs = env.items() if isinstance(env, dict) else (e.partition("=")[::2] for e in env)
    for key, value in pairs:
        m = re.match(r"\$[^{]*\{([^}]*)\}", str(value))
        if m and not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_.]*", re.split(r":?[-?]", m[1], maxsplit=1)[0]):
            sys.exit(f"Coolify refuses {key} of {name}: it reads {m[1]!r} as a variable name")
    if "network_mode" not in svc:
        nets = svc.get("networks", ["default"] if "networks" not in svc else [])
        if isinstance(nets, list):
            nets = {n: None for n in nets}
        nets[project] = None
        svc["networks"] = nets
    svc["container_name"] = f"{name}-{project}"
    kept = []
    for e in svc.get("env_file", []) if isinstance(svc.get("env_file"), list) else [svc["env_file"]] if "env_file" in svc else []:
        p = e["path"] if isinstance(e, dict) else e
        if os.path.isfile(p):
            kept.append(e)
        else:
            print(f"Coolify skips env_file {p} of {name}", file=sys.stderr)
    svc["env_file"] = kept + [".env"]
    vols = []
    for v in svc.get("volumes", []):
        if isinstance(v, str):
            src = v.split(":")[0]
            if not src.startswith(("./", "/", "~", "..")) and src not in top_volumes:
                vol = f"{project}_{src.replace('.', '')}" or f"{project}_dot"
                print(f"Coolify makes {src} of {name} a named volume", file=sys.stderr)
                top_volumes[vol] = {"name": vol}
                v = vol + v[len(src):]
        vols.append(v)
    if vols:
        svc["volumes"] = vols
doc.setdefault("networks", {})[project] = {"name": project, "external": True}
yaml.dump(doc, open(path, "w"), Dumper=Dumper, sort_keys=False, width=1 << 20)
