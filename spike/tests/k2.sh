# shellcheck shell=bash
# Group k2: Kong takes an unhealthy upstream target out of service and brings it back (K-2).

k2_ctl() {  # <target> <path>: PUT a test control inside the target
  dco exec -T "$1" node -e 'fetch("http://127.0.0.1:8080"+process.argv[1],{method:"PUT"}).then(r=>r.text()).then(console.log)' "$2" > /dev/null
}
k2_reset() { k2_ctl target-a /_spike/ready/true; k2_ctl target-a /_spike/fail/false; k2_ctl target-b /_spike/ready/true; k2_ctl target-b /_spike/fail/false; }
k2_hits() {  # <n>: prints "a=<n> b=<n> err=<n>"
  local url _ t a=0 b=0 e=0
  url=$(kong_url)
  for _ in $(seq 1 "$1"); do
    t=$(curl -ksS "$url/spike/k2" | jq -r '.target // "err"' 2>/dev/null)
    case "$t" in target-a) a=$((a + 1)) ;; target-b) b=$((b + 1)) ;; *) e=$((e + 1)) ;; esac
  done
  echo "a=$a b=$b err=$e"
}
k2_p_both() { [[ $1 =~ a=([0-9]+)\ b=([0-9]+)\ err=0 ]] && [ "${BASH_REMATCH[1]}" -gt 0 ] && [ "${BASH_REMATCH[2]}" -gt 0 ]; }
k2_p_only_b() { [[ $1 =~ a=0\ b=([0-9]+)\ err=0 ]]; }
k2_p_passive() { [[ $1 =~ a=([0-9]+)\ b=([0-9]+)\ err=([0-9]+) ]] && [ "${BASH_REMATCH[1]}" -eq 0 ] && [ "${BASH_REMATCH[3]}" -le 2 ]; }

k2_reset
sleep 3
_c=$(k2_hits 20); check K-2-before "both targets serve when healthy ($_c)" k2_p_both "$_c"
k2_ctl target-a /_spike/ready/false; sleep 5
_c=$(k2_hits 20); check K-2-out "target-a's /readyz at 503 takes it out: only target-b serves ($_c)" k2_p_only_b "$_c"
k2_ctl target-a /_spike/ready/true; sleep 5
_c=$(k2_hits 20); check K-2-back "target-a ready again: both serve ($_c)" k2_p_both "$_c"
# Passive: target-a answers 500 to traffic while its /readyz stays 200. Failures reach the client
# (retries 0), so at most the first 2 are errors; after that target-a gets nothing.
k2_ctl target-a /_spike/fail/true
_c=$(k2_hits 20); check K-2-passive-out "target-a failing traffic is taken out after at most 2 errors ($_c)" k2_p_passive "$_c"
k2_ctl target-a /_spike/fail/false; sleep 5
_c=$(k2_hits 20); check K-2-passive-back "the active check brings target-a back once it stops failing ($_c)" k2_p_both "$_c"
unset _c
