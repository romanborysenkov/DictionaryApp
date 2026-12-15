#!/usr/bin/env bash
# Smoke test for stage 0 (auth, me, settings) against a running server on an EMPTY database.
# Usage: bash server/tests/api_smoke.sh            (DICT_API=host:port/api/v1 to point elsewhere)
set -u
cd "$(mktemp -d)"
B=${DICT_API:-localhost:8090/api/v1}
H=(-H 'Content-Type: application/json' -H 'X-Dict-CSRF: 1')
FAIL=0
check() { # check <name> <expected> <actual>
  if [[ "$2" == "$3" ]]; then echo "ok   $1"; else echo "FAIL $1: expected '$2', got '$3'"; FAIL=1; fi
}
code() { curl -s -o body.json -w '%{http_code}' "$@"; }
field() { python3 -c "import sys,json;d=json.load(open('body.json'));print($1)"; }

check "health"                 200 "$(code $B/health)"
check "unknown route 404"      404 "$(code $B/nope)"
check "auth config"            200 "$(code $B/auth/config)"
check "signup open (no users)" True "$(field "d['signup_open']")"
check "me without login"       401 "$(code $B/me)"
check "register without CSRF"  403 "$(code -X POST $B/auth/register -H 'Content-Type: application/json' -d '{"email":"me@example.com","password":"password-123"}')"
check "register weak password" 400 "$(code "${H[@]}" -X POST $B/auth/register -d '{"email":"me@example.com","password":"short"}')"
check "register bad email"     400 "$(code "${H[@]}" -X POST $B/auth/register -d '{"email":"nope","password":"password-123"}')"
check "register"               201 "$(code -c jar "${H[@]}" -X POST $B/auth/register -d '{"email":"Me@Example.com","password":"password-123","display_name":"Роман"}')"
check "email lower-cased"      me@example.com "$(field "d['email']")"
check "has password"           True "$(field "d['has_password']")"
check "signup closed now"      False "$(code $B/auth/config >/dev/null; field "d['signup_open']")"
check "second register closed" 403 "$(code "${H[@]}" -X POST $B/auth/register -d '{"email":"other@example.com","password":"password-123"}')"
check "me"                     200 "$(code -b jar $B/me)"
check "me name"                Роман "$(field "d['display_name']")"
check "rename"                 200 "$(code -b jar "${H[@]}" -X PATCH $B/me -d '{"display_name":"Roman"}')"
check "renamed"                Roman "$(field "d['display_name']")"
check "settings empty"         200 "$(code -b jar $B/settings)"
check "settings is object"     "{}" "$(field "json.dumps(d['settings'])")"
check "settings not object"    400 "$(code -b jar "${H[@]}" -X PUT $B/settings -d '{"settings":[1]}')"
check "settings save"          200 "$(code -b jar "${H[@]}" -X PUT $B/settings -d '{"settings":{"ui":{"locale":"en","theme":"dark"}}}')"
check "settings saved"         dark "$(code -b jar $B/settings >/dev/null; field "d['settings']['ui']['theme']")"
check "wrong password"         401 "$(code "${H[@]}" -X POST $B/auth/login -d '{"email":"me@example.com","password":"wrong-pass"}')"
check "login"                  200 "$(code -c jar2 "${H[@]}" -X POST $B/auth/login -d '{"email":"ME@example.com","password":"password-123"}')"
RT_OLD=$(grep dict_rt jar2 | awk '{print $7}')
check "refresh"                200 "$(code -b jar2 -c jar2 "${H[@]}" -X POST $B/auth/refresh)"
RT_NEW=$(grep dict_rt jar2 | awk '{print $7}')
check "refresh rotates token"  yes "$([[ -n "$RT_NEW" && "$RT_OLD" != "$RT_NEW" ]] && echo yes || echo no)"
check "old refresh token dead" 401 "$(code "${H[@]}" -X POST $B/auth/refresh -H "Cookie: dict_rt=$RT_OLD")"
check "change pw, wrong current" 401 "$(code -b jar "${H[@]}" -X POST $B/me/password -d '{"current_password":"nope-nope","new_password":"password-456"}')"
check "change password"        204 "$(code -b jar "${H[@]}" -X POST $B/me/password -d '{"current_password":"password-123","new_password":"password-456"}')"
check "other session ended"    401 "$(code -b jar2 $B/me)"
check "this session lives"     200 "$(code -b jar $B/me)"
check "login new password"     200 "$(code "${H[@]}" -X POST $B/auth/login -d '{"email":"me@example.com","password":"password-456"}')"
check "google off"             404 "$(code "${H[@]}" -X POST $B/auth/google -d '{"credential":"x"}')"
check "logout"                 204 "$(code -b jar -c jar "${H[@]}" -X POST $B/auth/logout)"
check "me after logout"        401 "$(code -b jar $B/me)"
exit $FAIL
