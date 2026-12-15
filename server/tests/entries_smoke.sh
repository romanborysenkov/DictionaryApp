#!/usr/bin/env bash
# Smoke test for stage 1 (dictionary: entries, tags, bulk, files) against a running server on an EMPTY database.
# Usage: bash server/tests/entries_smoke.sh            (DICT_API=host:port/api/v1 to point elsewhere)
set -u
cd "$(mktemp -d)"
B=${DICT_API:-localhost:8090/api/v1}
H=(-H 'Content-Type: application/json' -H 'X-Dict-CSRF: 1')
FAIL=0
check() { if [[ "$2" == "$3" ]]; then echo "ok   $1"; else echo "FAIL $1: expected '$2', got '$3'"; FAIL=1; fi; }
code() { curl -s -o body.json -w '%{http_code}' "$@"; }
field() { python3 -c "import sys,json;d=json.load(open('body.json'));print($1)"; }

check "register"               201 "$(code -c jar "${H[@]}" -X POST $B/auth/register -d '{"email":"me@example.com","password":"password-123"}')"
check "list empty"             200 "$(code -b jar $B/entries)"
check "total 0"                0 "$(field "d['total']")"
check "no translation"         400 "$(code -b jar "${H[@]}" -X POST $B/entries -d '{"text_en":"persistent","translations":[" "]}')"
check "bad kind"               400 "$(code -b jar "${H[@]}" -X POST $B/entries -d '{"text_en":"x","kind":"verb","translations":["x"]}')"
ID=11111111-2222-4333-8444-555555555555
check "create with client id"  201 "$(code -b jar "${H[@]}" -X POST $B/entries -d '{"id":"'$ID'","text_en":"persistent","translations":["наполегливий","стійкий","наполегливий"],"transcription":"/pəˈsɪstənt/","part_of_speech":"прикметник","level":"B2","examples":[{"en":"She was persistent.","uk":"Вона була наполегливою."},{"en":""}],"tags":["робота"," з серіалу ","робота"]}')"
check "id kept"                $ID "$(field "d['id']")"
check "translations deduped"   2 "$(field "len(d['translations'])")"
check "empty example dropped"  1 "$(field "len(d['examples'])")"
check "tags trimmed, deduped"  "['з серіалу', 'робота']" "$(field "d['tags']")"
check "retry create is same"   201 "$(code -b jar "${H[@]}" -X POST $B/entries -d '{"id":"'$ID'","text_en":"persistent","translations":["a"]}')"
check "retry kept data"        2 "$(field "len(d['translations'])")"
check "duplicate text"         409 "$(code -b jar "${H[@]}" -X POST $B/entries -d '{"text_en":"PERSISTENT","translations":["x"]}')"
check "idiom"                  201 "$(code -b jar "${H[@]}" -X POST $B/entries -d '{"kind":"idiom","text_en":"break the ice","translations":["розрядити атмосферу"]}')"
ICE=$(field "d['id']")
check "bulk"                   200 "$(code -b jar "${H[@]}" -X POST $B/entries/bulk -d '{"items":[{"text_en":"thorough","translations":["ретельний"]},{"text_en":"persistent","translations":["x"]},{"text_en":"look forward to","kind":"phrasal_verb","translations":["з нетерпінням чекати"]},{"text_en":"Thorough","translations":["y"]}]}')"
check "bulk created"           2 "$(field "d['created']")"
check "bulk skipped"           "['persistent', 'Thorough']" "$(field "d['skipped']")"
check "bulk bad row"           400 "$(code -b jar "${H[@]}" -X POST $B/entries/bulk -d '{"items":[{"text_en":"a","translations":["b"]},{"text_en":"c"}]}')"
check "bulk bad row message"   "Рядок 2: Додайте хоча б один переклад" "$(field "d['error']['message']")"
check "list"                   200 "$(code -b jar $B/entries)"
check "total 4"                4 "$(field "d['total']")"
check "counts"                 "4 2 1 1" "$(field "' '.join(str(d['counts'][k]) for k in ['all','word','idiom','phrasal_verb'])")"
check "tags list"              "['з серіалу', 'робота']" "$(field "d['tags']")"
check "search UA"              "persistent" "$(code -b jar "$B/entries?q=%D1%81%D1%82%D1%96%D0%B9%D0%BA" >/dev/null; field "' '.join(i['text_en'] for i in d['items'])")"
check "search EN, case"        "break the ice" "$(code -b jar "$B/entries?q=ICE" >/dev/null; field "' '.join(i['text_en'] for i in d['items'])")"
check "filter kind"            "look forward to" "$(code -b jar "$B/entries?kind=phrasal_verb" >/dev/null; field "' '.join(i['text_en'] for i in d['items'])")"
check "filter tag"             "persistent" "$(code -b jar "$B/entries?tag=%D1%80%D0%BE%D0%B1%D0%BE%D1%82%D0%B0" >/dev/null; field "' '.join(i['text_en'] for i in d['items'])")"
check "update"                 200 "$(code -b jar "${H[@]}" -X PUT $B/entries/$ICE -d '{"kind":"idiom","text_en":"break the ice","translations":["розрядити атмосферу","почати розмову"],"tags":["спілкування"]}')"
check "updated"                "2 ['спілкування']" "$(field "str(len(d['translations']))+' '+str(d['tags'])")"
check "update to duplicate"    409 "$(code -b jar "${H[@]}" -X PUT $B/entries/$ICE -d '{"text_en":"thorough","translations":["x"]}')"
check "unknown entry"          404 "$(code -b jar $B/entries/00000000-0000-4000-8000-000000000000)"
check "not a uuid"             404 "$(code -b jar $B/entries/abc)"
printf '\x89PNG\r\n\x1a\n0000000000000000' > pic.png
check "upload png"             201 "$(code -b jar -H 'X-Dict-CSRF: 1' -H 'Content-Type: image/png' --data-binary @pic.png -X POST $B/files)"
PIC=$(field "d['id']")
check "upload sniffed"         image/png "$(field "d['mime']")"
echo 'not an image' > bad.txt
check "upload text refused"    415 "$(code -b jar -H 'X-Dict-CSRF: 1' --data-binary @bad.txt -X POST $B/files)"
check "attach picture"         200 "$(code -b jar "${H[@]}" -X PUT $B/entries/$ID -d '{"text_en":"persistent","translations":["наполегливий"],"image_id":"'$PIC'"}')"
check "picture served"         200 "$(curl -s -o got.png -w '%{http_code}' -b jar $B/files/$PIC)"
check "same bytes"             yes "$(cmp -s pic.png got.png && echo yes || echo no)"
check "foreign picture id"     400 "$(code -b jar "${H[@]}" -X PUT $B/entries/$ID -d '{"text_en":"persistent","translations":["x"],"image_id":"00000000-0000-4000-8000-000000000000"}')"
check "delete"                 204 "$(code -b jar "${H[@]}" -X DELETE $B/entries/$ICE)"
check "deleted is gone"        404 "$(code -b jar $B/entries/$ICE)"
check "text free again"        201 "$(code -b jar "${H[@]}" -X POST $B/entries -d '{"text_en":"break the ice","translations":["x"]}')"
check "no auth"                401 "$(code $B/entries)"
exit $FAIL
