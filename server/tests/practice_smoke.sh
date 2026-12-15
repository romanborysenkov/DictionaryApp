#!/usr/bin/env bash
# Smoke test for stage 2 (practice: cards, reviews, entry status) against a running server on an EMPTY database.
# Usage: bash server/tests/practice_smoke.sh            (DICT_API=host:port/api/v1 to point elsewhere)
set -u
cd "$(mktemp -d)"
B=${DICT_API:-localhost:8090/api/v1}
H=(-H 'Content-Type: application/json' -H 'X-Dict-CSRF: 1')
FAIL=0
check() { if [[ "$2" == "$3" ]]; then echo "ok   $1"; else echo "FAIL $1: expected '$2', got '$3'"; FAIL=1; fi; }
code() { curl -s -o body.json -w '%{http_code}' "$@"; }
field() { python3 -c "import sys,json;d=json.load(open('body.json'));print($1)"; }
E=aaaaaaaa-0000-4000-8000-000000000001
R1=bbbbbbbb-0000-4000-8000-000000000001
R2=bbbbbbbb-0000-4000-8000-000000000002
R3=bbbbbbbb-0000-4000-8000-000000000003
review() { # id direction rating reviewed_at state stability due
  echo '{"id":"'$1'","entry_id":"'$E'","direction":"'$2'","rating":'$3',"mode":"'${MODE:-flashcard}'","reviewed_at":"'$4'","duration_ms":1500,"card":{"state":"'$5'","stability":'$6',"difficulty":5.1,"due":"'$7'","last_review":"'$4'","reps":1,"lapses":0}}'
}

check "register"            201 "$(code -c jar "${H[@]}" -X POST $B/auth/register -d '{"email":"me@example.com","password":"password-123"}')"
check "cards need auth"     401 "$(code $B/cards)"
check "create entry"        201 "$(code -b jar "${H[@]}" -X POST $B/entries -d '{"id":"'$E'","text_en":"outcome","translations":["результат"]}')"
check "status new"          new "$(field "d['status']")"
check "no progress"         0 "$(field "len(d['progress'])")"
check "cards empty"         0 "$(code -b jar $B/cards >/dev/null; field "len(d['items'])")"
check "review needs csrf"   403 "$(code -b jar -H 'Content-Type: application/json' -X POST $B/reviews -d '{"items":['"$(review $R1 en_uk 3 2026-01-10T10:00:00.000Z review 3.2 2026-01-13T10:00:00.000Z)"']}')"
check "bad rating"          400 "$(code -b jar "${H[@]}" -X POST $B/reviews -d '{"items":['"$(review $R1 en_uk 5 2026-01-10T10:00:00.000Z review 3.2 2026-01-13T10:00:00.000Z)"']}')"
check "bad time"            400 "$(code -b jar "${H[@]}" -X POST $B/reviews -d '{"items":['"$(review $R1 en_uk 3 yesterday review 3.2 2026-01-13T10:00:00.000Z)"']}')"
check "bad message"         "Відповідь 1: Поле «reviewed_at» має бути часом ISO 8601 (UTC)" "$(field "d['error']['message']")"
check "review"              200 "$(code -b jar "${H[@]}" -X POST $B/reviews -d '{"items":['"$(review $R1 en_uk 3 2026-01-10T10:00:00.000Z review 3.2 2026-01-13T10:00:00.000Z)"']}')"
check "accepted"            1 "$(field "d['accepted']")"
check "resend is duplicate" "0 1" "$(code -b jar "${H[@]}" -X POST $B/reviews -d '{"items":['"$(review $R1 en_uk 3 2026-01-10T10:00:00.000Z review 3.2 2026-01-13T10:00:00.000Z)"']}' >/dev/null; field "d['accepted'], d['duplicates']" | tr -d '(),')"
check "card stored"         "en_uk review 3.2" "$(code -b jar $B/cards >/dev/null; field "' '.join(str(x) for x in [d['items'][0]['direction'], d['items'][0]['state'], d['items'][0]['stability']])")"
check "status learning"     learning "$(code -b jar $B/entries/$E >/dev/null; field "d['status']")"
check "older answer later"  200 "$(code -b jar "${H[@]}" -X POST $B/reviews -d '{"items":['"$(review $R2 en_uk 1 2026-01-09T10:00:00.000Z relearning 0.5 2026-01-09T10:10:00.000Z)"']}')"
check "older kept out"      "review 3.2" "$(code -b jar $B/cards >/dev/null; field "' '.join(str(x) for x in [d['items'][0]['state'], d['items'][0]['stability']])")"
check "first answer time"   "2026-01-09T10:00:00.000Z" "$(field "d['items'][0]['created_at']")"
check "both ways learned"   200 "$(code -b jar "${H[@]}" -X POST $B/reviews -d '{"items":['"$(review $R3 uk_en 4 2026-02-10T10:00:00.000Z review 40 2026-03-20T10:00:00.000Z)"','"$(review cccccccc-0000-4000-8000-000000000001 en_uk 4 2026-02-11T10:00:00.000Z review 30 2026-03-20T10:00:00.000Z)"']}')"
check "status learned"      learned "$(code -b jar $B/entries/$E >/dev/null; field "d['status']")"
check "progress 2 ways"     "en_uk uk_en" "$(field "' '.join(p['direction'] for p in d['progress'])")"
check "status filter"       outcome "$(code -b jar "$B/entries?status=learned" >/dev/null; field "' '.join(i['text_en'] for i in d['items'])")"
check "status counts"       "0 0 1" "$(field "' '.join(str(d['statuses'][k]) for k in ['new','learning','learned'])")"
check "bad status"          400 "$(code -b jar "$B/entries?status=done")"
check "unknown entry skip"  1 "$(code -b jar "${H[@]}" -X POST $B/reviews -d '{"items":[{"id":"dddddddd-0000-4000-8000-000000000001","entry_id":"eeeeeeee-0000-4000-8000-000000000001","direction":"en_uk","rating":3,"mode":"type","reviewed_at":"2026-02-12T10:00:00Z","card":{"state":"review","stability":2,"difficulty":5,"due":"2026-02-14T10:00:00Z","last_review":"2026-02-12T10:00:00Z","reps":1,"lapses":0}}]}' >/dev/null; field "d['skipped']")"
for m in pairs build cloze; do
  check "mode $m"           200 "$(MODE=$m code -b jar "${H[@]}" -X POST $B/reviews -d '{"items":['"$(MODE=$m review $(python3 -c 'import uuid;print(uuid.uuid4())') en_uk 3 2026-02-13T10:00:00.000Z review 31 2026-03-21T10:00:00.000Z)"']}')"
done
check "unknown mode"        400 "$(MODE=quiz code -b jar "${H[@]}" -X POST $B/reviews -d '{"items":['"$(MODE=quiz review bbbbbbbb-0000-4000-8000-000000000009 en_uk 3 2026-02-13T10:00:00.000Z review 31 2026-03-21T10:00:00.000Z)"']}')"
check "delete entry"        204 "$(code -b jar "${H[@]}" -X DELETE $B/entries/$E)"
check "cards hidden"        0 "$(code -b jar $B/cards >/dev/null; field "len(d['items'])")"

exit $FAIL
