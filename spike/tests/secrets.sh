# shellcheck shell=bash
# Group secrets: B-1 to B-4 on the secret files. Sourced by scripts/spike-check, and by static.sh
# with SECRETS_ROOT set to a temp copy. Plan 01-10 adds the per-container checks.

sec_root=${SECRETS_ROOT:-$ROOT}

sec_entries() { awk '/^secrets:/ {on=1; next} on && /^  [A-Za-z0-9_.-]+: *[a-z-]+ *$/ {gsub(/:/, ""); print $1, $2}' "$sec_root/platform/secrets.base.yaml"; }

sec_b1_files() {
  local name kind bad=0
  (cd "$sec_root" && scripts/secrets-init) || return 1
  while read -r name kind; do
    case "$kind" in
      certificate) for x in crt key; do [ -f "$sec_root/secrets/$name.$x" ] || { echo "missing $name.$x"; bad=1; }; done ;;
      *) [ -f "$sec_root/secrets/$name" ] || { echo "missing $name"; bad=1; } ;;
    esac
  done < <(sec_entries)
  return "$bad"
}
sec_b1_once() {
  local a b
  a=$(cd "$sec_root" && sha256sum secrets/*)
  (cd "$sec_root" && scripts/secrets-init) || return 1
  b=$(cd "$sec_root" && sha256sum secrets/*)
  [ "$a" = "$b" ]
}
sec_b1_fga_env() { [ -f "$sec_root/generated/fga.env" ] && [ ! -s "$sec_root/generated/fga.env" ]; }
sec_b1_ignored() { git -C "$ROOT" check-ignore -q secrets/x && git -C "$ROOT" check-ignore -q generated/fga.env; }

sec_b2() {
  local name kind f bad=0
  while read -r name kind; do
    f="$sec_root/secrets/$name"
    case "$kind" in
      password)
        grep -Eq '^[A-Za-z0-9]+$' "$f" || { echo "$name not alphanumeric"; bad=1; }
        [ "$(tail -c1 "$f" | od -An -c | tr -d ' ')" != '\n' ] || { echo "$name ends in a newline"; bad=1; } ;;
      pem-key)
        openssl pkey -in "$f" -noout -text 2>/dev/null | grep -q ED25519 || { echo "$name not Ed25519"; bad=1; } ;;
    esac
    case "$kind" in password|pem-key|config)
      [ "$(tail -c1 "$f" | od -An -c | tr -d ' ')" != '\n' ] || { echo "$name ends in a newline"; bad=1; } ;;
    esac
    echo "$name ($kind) checked"
  done < <(sec_entries)
  return "$bad"
}
sec_b3() { openssl x509 -in "$sec_root/secrets/kong_tls.crt" -noout -subject | tee /dev/stderr | grep -q 'self-signed'; }
sec_b4() {
  local f bad=0
  [ "$(stat -c %a "$sec_root/secrets")" = 700 ] || { echo "secrets is $(stat -c %a "$sec_root/secrets")"; bad=1; }
  for f in "$sec_root"/secrets/*; do
    [ "$(stat -c %a "$f")" = 444 ] || { echo "${f##*/} is $(stat -c %a "$f")"; bad=1; }
  done
  return "$bad"
}

check B-1-files "secrets-init writes every entry of platform/secrets.base.yaml" sec_b1_files
check B-1-once "a second secrets-init run changes no file" sec_b1_once
check B-1-fga-env "generated/fga.env exists and is empty" sec_b1_fga_env
check B-1-ignored "./secrets and ./generated are git-ignored" sec_b1_ignored
check B-2 "passwords alphanumeric, keys Ed25519, no trailing newline" sec_b2
check B-3 "Kong's certificate says it is self-signed" sec_b3
check B-4 "./secrets is 0700 and every file 0444" sec_b4
