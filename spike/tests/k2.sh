# shellcheck shell=bash
# Group k2: Kong takes an unhealthy upstream target out of service and brings it back (K-2).

k2_ctl() {  # <target> <path>: PUT a test control inside the target
  dco exec -T "$1" node -e 'fetch("http://127.0.0.1:8080"+process.argv[1],{method:"PUT"}).then(r=>r.text()).then(console.log)' "$2" > /dev/null
}
k2_readyz() {  # <target>: the status code of the target's own /readyz
  dco exec -T "$1" node -e 'fetch("http://127.0.0.1:8080/readyz").then(r=>console.log(r.status))'
}
k2_probes() {  # <target>: how many /readyz probes the target has answered
  dco exec -T "$1" node -e 'fetch("http://127.0.0.1:8080/_spike/probes").then(r=>r.json()).then(b=>console.log(b.probes))'
}
k2_until() {  # <predicate> <max s>: k2_hits 20 once a second until the predicate holds; prints the last result and the wait
  local c i
  for i in $(seq 1 "$2"); do
    sleep 1; c=$(k2_hits 20)
    "$1" "$c" && break
  done
  echo "$c after ${i} s"
}
k2_reset() { k2_ctl target-a /_spike/ready/true; k2_ctl target-a /_spike/fail/false; k2_ctl target-b /_spike/ready/true; k2_ctl target-b /_spike/fail/false; }
k2_hits() {  # <n>: prints "a=<n> b=<n> err=<n> seq=<A|B|E per request>"
  local url _ t a=0 b=0 e=0 q=
  url=$(kong_url)
  for _ in $(seq 1 "$1"); do
    t=$(curl -ksS "$url/spike/k2" | jq -r '.target // "err"' 2>/dev/null)
    case "$t" in target-a) a=$((a + 1)); q+=A ;; target-b) b=$((b + 1)); q+=B ;; *) e=$((e + 1)); q+=E ;; esac
  done
  echo "a=$a b=$b err=$e seq=$q"
}
k2_p_both() { [[ $1 =~ a=([0-9]+)\ b=([0-9]+)\ err=0 ]] && [ "${BASH_REMATCH[1]}" -gt 0 ] && [ "${BASH_REMATCH[2]}" -gt 0 ]; }
k2_p_only_b() { [[ $1 =~ a=0\ b=([0-9]+)\ err=0 ]]; }
# Kong shares the failure counter between its 2 workers but tells the other worker the target is
# unhealthy by an async worker event, so one more request can reach target-a on the other worker:
# at most http_failures (2) + 2 errors, all early (round-robin interleaves target-b), then target-b only.
k2_p_passive() { [[ $1 =~ a=0\ b=[0-9]+\ err=([0-9]+)\ seq=[BE]*B{10}$ ]] && [ "${BASH_REMATCH[1]}" -le 4 ]; }

k2_reset
sleep 3
_c=$(k2_hits 20); check K-2-before "both targets serve when healthy ($_c)" k2_p_both "$_c"
# Active: the checks run every 1 s and need 2 failures or 2 successes, so a change shows in about
# 2 s; the wait is polled (up to 20 s) because a loaded runner was slower than a fixed 5 s sleep.
k2_ctl target-a /_spike/ready/false
echo "target-a /readyz now answers $(k2_readyz target-a)"
_p=$(k2_probes target-a)
_c=$(k2_until k2_p_only_b 20)
echo "Kong's /readyz probes to target-a during the wait: $(( $(k2_probes target-a) - _p ))"
check K-2-out "target-a's /readyz at 503 takes it out: only target-b serves ($_c)" k2_p_only_b "$_c"
k2_ctl target-a /_spike/ready/true
_c=$(k2_until k2_p_both 20); check K-2-back "target-a ready again: both serve ($_c)" k2_p_both "$_c"
# Passive: target-a answers 500 to traffic while its /readyz stays 200. Failures reach the client
# (retries 0), so only the first few are errors; after that target-a gets nothing.
k2_ctl target-a /_spike/fail/true
_c=$(k2_hits 20); check K-2-passive-out "target-a failing traffic is taken out: at most 4 errors, then only target-b for the last 10 ($_c)" k2_p_passive "$_c"
k2_ctl target-a /_spike/fail/false
_c=$(k2_until k2_p_both 20); check K-2-passive-back "the active check brings target-a back once it stops failing ($_c)" k2_p_both "$_c"
unset _c _p
