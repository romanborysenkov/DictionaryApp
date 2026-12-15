#!/usr/bin/env bash
# Smoke test for stage 4 (push reminders) against a running server on an EMPTY database, started with DICT_ENV=dev
# (http://127.0.0.1 endpoints allowed) and a short reminder interval: DICT_REMINDER_INTERVAL=2.
# Needs node and network access to npm once (the receiver decrypts with the http_ece package).
# Usage: bash server/tests/push_smoke.sh
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
cd "$(mktemp -d)"
B=${DICT_API:-localhost:8090/api/v1}
H=(-H 'Content-Type: application/json' -H 'X-Dict-CSRF: 1')
FAIL=0
check() { if [[ "$2" == "$3" ]]; then echo "ok   $1"; else echo "FAIL $1: expected '$2', got '$3'"; FAIL=1; fi; }
code() { curl -s -o body.json -w '%{http_code}' "$@"; }
field() { python3 -c "import sys,json;d=json.load(open('body.json'));print($1)"; }
got() { python3 -c "import json;L=[json.loads(l) for l in open('rx.jsonl')] if __import__('os').path.exists('rx.jsonl') else [];print($1)"; }

npm i --silent --no-save --prefix rxmods http_ece@1.2.0 >/dev/null 2>&1
PORT=$((20000 + RANDOM % 20000))
NODE_PATH=rxmods/node_modules node "$HERE/push_receiver.js" $PORT rx.jsonl > keys.json &
RX=$!
trap 'kill $RX 2>/dev/null' EXIT
sleep 1
P256=$(python3 -c "import json;print(json.load(open('keys.json'))['p256dh'])")
AUTH=$(python3 -c "import json;print(json.load(open('keys.json'))['auth'])")
sub() { echo '{"endpoint":"http://127.0.0.1:'$PORT$1'","keys":{"p256dh":"'$P256'","auth":"'$AUTH'"},"user_agent":"smoke"}'; }
# a local time one minute ago in a zone, as HH:MM
ago() { python3 -c "from datetime import datetime,timedelta;from zoneinfo import ZoneInfo;print((datetime.now(ZoneInfo('$1'))-timedelta(minutes=1)).strftime('%H:%M'))"; }

check "register"              201 "$(code -c jar "${H[@]}" -X POST $B/auth/register -d '{"email":"me@example.com","password":"password-123"}')"
check "push needs auth"       401 "$(code $B/push)"
check "public key"            "65 0" "$(code -b jar $B/push >/dev/null; python3 -c "import json,base64;d=json.load(open('body.json'));k=d['public_key'];print(len(base64.urlsafe_b64decode(k+'='*(-len(k)%4))), len(d['subscriptions']))")"
check "subscribe needs csrf"  403 "$(code -b jar -H 'Content-Type: application/json' -X POST $B/push/subscriptions -d "$(sub /ok/1)")"
check "bad endpoint"          400 "$(code -b jar "${H[@]}" -X POST $B/push/subscriptions -d '{"endpoint":"ftp://x/y","keys":{"p256dh":"'$P256'","auth":"'$AUTH'"}}')"
check "bad keys"              400 "$(code -b jar "${H[@]}" -X POST $B/push/subscriptions -d '{"endpoint":"https://push.example.com/x","keys":{"p256dh":"AAAA","auth":"'$AUTH'"}}')"
check "subscribe"             204 "$(code -b jar "${H[@]}" -X POST $B/push/subscriptions -d "$(sub /ok/1)")"
check "subscribe again"       204 "$(code -b jar "${H[@]}" -X POST $B/push/subscriptions -d "$(sub /ok/1)")"
check "listed once"           "1 smoke" "$(code -b jar $B/push >/dev/null; field "len(d['subscriptions']), d['subscriptions'][0]['user_agent']" | tr -d "(),'")"

check "test push"             "1 0 0" "$(code -b jar "${H[@]}" -X POST $B/push/test >/dev/null; field "d['sent'], d['failed'], d['removed']" | tr -d '(),')"
sleep 0.5
check "delivered + decrypted" "Час для англійської|До цілі ще 10 слів|/train" "$(got "'|'.join(L[-1]['message'][k] for k in ('title','body','url'))")"
check "vapid token valid"     "ok aes128gcm" "$(got "L[-1]['vapid'], L[-1]['encoding']")"
check "ttl set"               "86400" "$(got "L[-1]['ttl']")"

check "gone browser"          204 "$(code -b jar "${H[@]}" -X POST $B/push/subscriptions -d "$(sub /gone/2)")"
check "410 removes it"        "1 0 1" "$(code -b jar "${H[@]}" -X POST $B/push/test >/dev/null; field "d['sent'], d['failed'], d['removed']" | tr -d '(),')"
check "one left"              "1" "$(code -b jar $B/push >/dev/null; field "len(d['subscriptions'])")"

# Reminders by schedule. Each case uses its own time zone, so its local day is not yet taken by an earlier case.
check "add a word"            201 "$(code -b jar "${H[@]}" -X POST $B/entries -d '{"text_en":"remind","translations":["нагадати"]}')"
KDOW=$(python3 -c "from datetime import datetime;from zoneinfo import ZoneInfo;print(datetime.now(ZoneInfo('Pacific/Kiritimati')).isoweekday() % 7)")
OTHER=$(python3 -c "print([d for d in range(7) if d != $KDOW])")
N0=$(got "len(L)")
S0='{"settings":{"ui":{"locale":"en"},"goal":{"kind":"new","new":1},"reminders":{"enabled":true,"time":"'$(ago Pacific/Kiritimati)'","days":'$OTHER',"onlyIfBehind":false,"tz":"Pacific/Kiritimati"}}}'
check "not today's weekday"   200 "$(code -b jar "${H[@]}" -X PUT $B/settings -d "$S0")"
sleep 5
check "no reminder"           "$N0" "$(got "len(L)")"
S1='{"settings":{"ui":{"locale":"en"},"goal":{"kind":"new","new":1},"reminders":{"enabled":true,"time":"'$(ago Pacific/Kiritimati)'","days":[0,1,2,3,4,5,6],"onlyIfBehind":true,"tz":"Pacific/Kiritimati"}}}'
check "goal met, only behind" 200 "$(code -b jar "${H[@]}" -X PUT $B/settings -d "$S1")"
sleep 5
check "no reminder"           "$N0" "$(got "len(L)")"
S2='{"settings":{"ui":{"locale":"en"},"goal":{"kind":"reviews","reviews":20},"reminders":{"enabled":true,"time":"'$(ago Pacific/Pago_Pago)'","days":[0,1,2,3,4,5,6],"onlyIfBehind":true,"tz":"Pacific/Pago_Pago"}}}'
check "behind the goal"       200 "$(code -b jar "${H[@]}" -X PUT $B/settings -d "$S2")"
sleep 5
check "reminder sent"         "Time for English|20 answers to go today|ok" "$(got "'|'.join((L[-1]['message']['title'], L[-1]['message']['body'], L[-1]['vapid']))")"
N1=$(got "len(L)")
sleep 5
check "once a day"            "$N1" "$(got "len(L)")"

check "unsubscribe"           204 "$(code -b jar "${H[@]}" -X POST $B/push/subscriptions/delete -d '{"endpoint":"http://127.0.0.1:'$PORT'/ok/1"}')"
check "none left"             "0" "$(code -b jar $B/push >/dev/null; field "len(d['subscriptions'])")"

[[ $FAIL == 0 ]] && echo "ALL PASSED" || { echo "SOME FAILED"; exit 1; }
