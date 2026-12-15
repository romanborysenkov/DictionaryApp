#!/usr/bin/env bash
# Smoke test for stage 3 (sync: pull changes after a cursor, push offline changes) against a running server on an
# EMPTY database. Usage: bash server/tests/sync_smoke.sh            (DICT_API=host:port/api/v1 to point elsewhere)
set -u
cd "$(mktemp -d)"
B=${DICT_API:-localhost:8090/api/v1}
H=(-H 'Content-Type: application/json' -H 'X-Dict-CSRF: 1')
FAIL=0
check() { if [[ "$2" == "$3" ]]; then echo "ok   $1"; else echo "FAIL $1: expected '$2', got '$3'"; FAIL=1; fi; }
code() { curl -s -o body.json -w '%{http_code}' "$@"; }
field() { python3 -c "import sys,json;d=json.load(open('body.json'));print($1)"; }
A=aaaaaaaa-0000-4000-8000-00000000000a
C=aaaaaaaa-0000-4000-8000-00000000000c
D=aaaaaaaa-0000-4000-8000-00000000000d

check "register"              201 "$(code -c jar "${H[@]}" -X POST $B/auth/register -d '{"email":"me@example.com","password":"password-123"}')"
check "sync needs auth"       401 "$(code "$B/sync")"
check "empty pull"            "0 0 False" "$(code -b jar "$B/sync" >/dev/null; field "len(d['entries']), len(d['cards']), d['more']" | tr -d '(),')"
C0=$(field "d['cursor']")
check "create (REST)"         201 "$(code -b jar "${H[@]}" -X POST $B/entries -d '{"id":"'$A'","text_en":"outcome","translations":["результат"]}')"
check "pull sees it"          "outcome" "$(code -b jar "$B/sync?since=$C0" >/dev/null; field "' '.join(e['text_en'] for e in d['entries'])")"
C1=$(field "d['cursor']")
check "nothing new"           "0" "$(code -b jar "$B/sync?since=$C1" >/dev/null; field "len(d['entries'])")"
check "push needs csrf"       403 "$(code -b jar -H 'Content-Type: application/json' -X POST $B/sync/push -d '{"ops":[]}')"
check "push empty"            400 "$(code -b jar "${H[@]}" -X POST $B/sync/push -d '{"ops":[]}')"
check "push ops"              200 "$(code -b jar "${H[@]}" -X POST $B/sync/push -d '{"ops":[
  {"id":"o1","type":"entry_put","entry":{"id":"'$C'","text_en":"reliable","translations":["надійний"],"tags":["work"]}},
  {"id":"o2","type":"entry_put","entry":{"id":"'$D'","text_en":"OUTCOME","translations":["x"]}},
  {"id":"o3","type":"entry_put","entry":{"id":"'$A'","text_en":"outcome","translations":["результат","наслідок"]}},
  {"id":"o4","type":"review","review":{"id":"bbbbbbbb-0000-4000-8000-000000000001","entry_id":"'$C'","direction":"en_uk","rating":3,"mode":"flashcard","reviewed_at":"2026-01-10T10:00:00.000Z","card":{"state":"review","stability":3.1,"difficulty":5,"due":"2026-01-13T10:00:00.000Z","last_review":"2026-01-10T10:00:00.000Z","reps":1,"lapses":0}}},
  {"id":"o5","type":"nope"},
  {"id":"o6","type":"entry_put","entry":{"text_en":"no id","translations":["x"]}}]}')"
check "results"               "o1:True o2:False o3:True o4:True o5:False o6:False" "$(field "' '.join(r['id']+':'+str(r['ok']) for r in d['results'])")"
check "duplicate reason"      "duplicate" "$(field "d['results'][1]['code']")"
check "pull after push"       "outcome reliable | 1" "$(code -b jar "$B/sync?since=$C1" >/dev/null; field "' '.join(sorted(e['text_en'] for e in d['entries'])) + ' | ' + str(len(d['cards']))")"
check "answer in pull"        "bbbbbbbb-0000-4000-8000-000000000001 3 2026-01-10T10:00:00.000Z" "$(field "' '.join(str(d['reviews'][0][k]) for k in ('id','rating','reviewed_at'))")"
check "update applied"        "['результат', 'наслідок']" "$(field "[e for e in d['entries'] if e['id']=='$A'][0]['translations']")"
check "offline entry kept id" "['work']" "$(field "[e for e in d['entries'] if e['id']=='$C'][0]['tags']")"
C2=$(field "d['cursor']")
check "delete op"             "True" "$(code -b jar "${H[@]}" -X POST $B/sync/push -d '{"ops":[{"id":"d","type":"entry_delete","entry_id":"'$A'"}]}' >/dev/null; field "d['results'][0]['ok']")"
check "pull sees delete"      "$A True" "$(code -b jar "$B/sync?since=$C2" >/dev/null; field "d['entries'][0]['id'] + ' ' + str(d['entries'][0]['deleted'])")"
check "edit after delete"     "True" "$(code -b jar "${H[@]}" -X POST $B/sync/push -d '{"ops":[{"id":"e","type":"entry_put","entry":{"id":"'$A'","text_en":"outcome","translations":["y"]}}]}' >/dev/null; field "d['results'][0]['ok']")"
check "delete wins"           404 "$(code -b jar $B/entries/$A)"
check "PUT creates by id"     200 "$(code -b jar "${H[@]}" -X PUT $B/entries/aaaaaaaa-0000-4000-8000-0000000000ee -d '{"text_en":"thorough","translations":["ретельний"]}')"
check "paging"                "1 True" "$(code -b jar "$B/sync?since=0&limit=1" >/dev/null; field "len(d['entries'])+len(d['cards']), d['more']" | tr -d '(),')"
check "full pull"             "3 1 1" "$(code -b jar "$B/sync?since=0" >/dev/null; field "len(d['entries']), len(d['cards']), len(d['reviews'])" | tr -d '(),')"
check "unknown cursor resets" "True" "$(code -b jar "$B/sync?since=999999999" >/dev/null; field "d['reset']")"
exit $FAIL
