#!/bin/sh
# Oneirodex handheld sync for muOS and KNULLI.
#
# Copies the games in your Oneirodex favorites (or one collection) to the
# handheld's ROM folders and keeps battery saves (.srm) in step with the
# server, so a game started in the browser continues here and back again.
#
# Needs only sh and curl. First run pairs with a code; the token is kept in
# oneirodex.conf beside this script. See docs/user/handheld-sync.md.
#
# Settings (oneirodex.conf or the environment):
#   SERVER   https://oneirodex.example.lan  (required)
#   SOURCE   favorites | mix | collection:<uuid>  (default favorites)
#            mix: favorites, then the best rated games of every system in turn
#   FIT      stop at this many GB, such as 60  (default: no limit)
#   CFW      muos | knulli                  (default: detected)
#   DEVICE   name shown when pairing        (default: hostname)

set -u

HERE=$(cd "$(dirname "$0")" && pwd)
CONF=${ONEIRODEX_CONF:-"$HERE/oneirodex.conf"}
# Test hook: a prefix put in front of every device path.
ROOT=${ONEIRODEX_ROOT:-}
SERVER=${SERVER:-}
TOKEN=${TOKEN:-}
SOURCE=${SOURCE:-favorites}
FIT=${FIT:-}
CFW=${CFW:-}
DEVICE=${DEVICE:-}
# shellcheck disable=SC1090
[ -f "$CONF" ] && . "$CONF"

TAB=$(printf '\t')
STATE_DIR=${ONEIRODEX_STATE:-"$HERE/.oneirodex"}
WORK=$(mktemp -d 2>/dev/null || echo "/tmp/oneirodex.$$")
mkdir -p "$WORK" "$STATE_DIR"
trap 'rm -rf "$WORK"' EXIT INT TERM
ROM_STATE="$STATE_DIR/roms.tsv"
SAVE_STATE="$STATE_DIR/saves.tsv"
touch "$ROM_STATE" "$SAVE_STATE"

say() { printf '%s\n' "$*"; }
fail() { say "Oneirodex: $*" >&2; exit 1; }

json_field() {
	# First "key":"value" or "key":number in one line of JSON.
	sed -n "s/.*\"$1\"[[:space:]]*:[[:space:]]*\"\{0,1\}\([^\",}]*\).*/\1/p" | head -n 1
}

save_conf() {
	umask 077
	{
		printf "SERVER='%s'\n" "$SERVER"
		printf "TOKEN='%s'\n" "$TOKEN"
		printf "SOURCE='%s'\n" "$SOURCE"
		[ -n "$FIT" ] && printf "FIT='%s'\n" "$FIT"
		[ -n "$CFW" ] && printf "CFW='%s'\n" "$CFW"
	} >"$CONF"
}

detect_cfw() {
	[ -n "$CFW" ] && return
	if [ -d "$ROOT/userdata/roms" ]; then
		CFW=knulli
	elif [ -d "$ROOT/mnt/mmc/ROMS" ]; then
		CFW=muos
	else
		fail "could not tell muOS from KNULLI; set CFW in $CONF"
	fi
}

api() {
	# api <curl args...>; the token rides in a header, never the URL.
	curl -fsS --connect-timeout 10 -H "Authorization: Bearer $TOKEN" "$@"
}

pair() {
	name=${DEVICE:-$(hostname 2>/dev/null || echo handheld)}
	start=$(curl -fsS --connect-timeout 10 -X POST -H 'Content-Type: application/json' \
		-d "{\"device_name\":\"$name\",\"preset\":\"handheld\"}" \
		"$SERVER/api/pairing/start") || fail "could not reach $SERVER"
	id=$(printf '%s' "$start" | json_field pairing_id)
	secret=$(printf '%s' "$start" | json_field poll_secret)
	code=$(printf '%s' "$start" | json_field code)
	[ -n "$id" ] && [ -n "$secret" ] || fail "pairing did not start"
	say "Pair this handheld: open $SERVER/pair and enter $code"
	tries=0
	while [ "$tries" -lt "${PAIR_TRIES:-120}" ]; do
		claim=$(curl -fsS -X POST -H 'Content-Type: application/json' \
			-d "{\"pairing_id\":\"$id\",\"poll_secret\":\"$secret\"}" \
			"$SERVER/api/pairing/claim") || fail "pairing failed"
		case $(printf '%s' "$claim" | json_field status) in
		paired)
			TOKEN=$(printf '%s' "$claim" | json_field token)
			save_conf
			say "Paired."
			return
			;;
		expired) fail "the code expired; run sync again for a new one" ;;
		esac
		tries=$((tries + 1))
		sleep "${PAIR_WAIT:-5}"
	done
	fail "nobody approved the code in time"
}

file_size() { wc -c <"$1" | tr -d ' '; }
file_mtime() { stat -c %Y "$1" 2>/dev/null || date -r "$1" +%s; }

state_get() { awk -F "$TAB" -v k="$2" '$1 == k { v = $0 } END { print v }' "$1"; }
state_put() {
	# state_put <file> <key> <fields...>: replace the row for key.
	file=$1
	key=$2
	shift 2
	awk -F "$TAB" -v k="$key" '$1 != k' "$file" >"$file.tmp"
	(
		IFS=$TAB
		printf '%s\t%s\n' "$key" "$*"
	) >>"$file.tmp"
	mv "$file.tmp" "$file"
}

fetch_rom() {
	uuid=$1
	size=$2
	rel=$3
	case $rel in
	*/)
		dir="$ROMS/$rel"
		known=$(state_get "$ROM_STATE" "$uuid" | cut -f 2)
		if [ -n "$known" ] && [ -f "$known" ]; then
			say "$known"
			return 0
		fi
		mkdir -p "$dir"
		# The server names repackaged files; take the name from the response.
		(cd "$dir" && api -J -O "$SERVER/api/downloadrom/$uuid") >&2 || return 1
		got=$(ls -t "$dir" | head -n 1)
		[ -n "$got" ] || return 1
		say "$dir$got"
		;;
	*)
		dest="$ROMS/$rel"
		if [ -f "$dest" ] && [ "$(file_size "$dest")" = "$size" ]; then
			say "$dest"
			return 0
		fi
		mkdir -p "$(dirname "$dest")"
		api -o "$dest.part" "$SERVER/api/downloadrom/$uuid" >&2 || {
			rm -f "$dest.part"
			return 1
		}
		mv "$dest.part" "$dest"
		say "$dest"
		;;
	esac
}

save_path_for() {
	# The .srm beside the firmware's save layout for a ROM on the device.
	rom=$1
	system=$(basename "$(dirname "$rom")")
	stem=$(basename "$rom")
	stem=${stem%.*}
	if [ "$BYSYS" = 1 ]; then
		say "$SAVES/$system/$stem.srm"
	else
		found=$(find "$SAVES" -type f -name "$stem.srm" 2>/dev/null | head -n 1)
		say "$found"
	fi
}

sync_save() {
	uuid=$1
	rom=$2
	srm=$(save_path_for "$rom")
	server=$(grep "^save$TAB$uuid$TAB" "$WORK/manifest" | head -n 1)
	server_rev=$(printf '%s' "$server" | cut -f 3)
	known=$(state_get "$SAVE_STATE" "$uuid")
	known_rev=$(printf '%s' "$known" | cut -f 2)
	known_mtime=$(printf '%s' "$known" | cut -f 3)
	local_mtime=""
	[ -n "$srm" ] && [ -f "$srm" ] && local_mtime=$(file_mtime "$srm")
	local_changed=0
	[ -n "$local_mtime" ] && [ "$local_mtime" != "$known_mtime" ] && local_changed=1
	server_changed=0
	[ -n "$server_rev" ] && [ "$server_rev" != "$known_rev" ] && server_changed=1

	if [ "$server_changed" = 1 ] && [ "$local_changed" = 1 ]; then
		# Both sides moved (or first sync with a save on each): keep the
		# handheld's file, park the server's beside it, and remember both so
		# the next change on the handheld uploads over the server copy.
		api -o "$srm.server" "$SERVER/api/games/$uuid/saves/cloud-sram" &&
			say "  save conflict: kept yours, the server copy is $(basename "$srm").server"
		state_put "$SAVE_STATE" "$uuid" "$server_rev" "$local_mtime"
		CONFLICTS=$((CONFLICTS + 1))
		return
	fi
	if [ "$local_changed" = 1 ]; then
		set -- -F "slot=cloud-sram" -F "file=@$srm"
		[ -n "$server_rev" ] && set -- "$@" -F "expected_revision=$server_rev"
		reply=$(api "$@" "$SERVER/api/games/$uuid/saves") || {
			say "  save upload refused for $(basename "$srm")"
			return
		}
		rev=$(printf '%s' "$reply" | json_field revision)
		state_put "$SAVE_STATE" "$uuid" "${rev:-1}" "$local_mtime"
		UPLOADED=$((UPLOADED + 1))
		return
	fi
	if [ "$server_changed" = 1 ]; then
		if [ -z "$srm" ]; then
			say "  $(basename "$rom"): start the game once so muOS makes its save folder"
			return
		fi
		mkdir -p "$(dirname "$srm")"
		api -o "$srm.part" "$SERVER/api/games/$uuid/saves/cloud-sram" || {
			rm -f "$srm.part"
			return
		}
		mv "$srm.part" "$srm"
		state_put "$SAVE_STATE" "$uuid" "$server_rev" "$(file_mtime "$srm")"
		DOWNLOADED=$((DOWNLOADED + 1))
	fi
}

main() {
	[ -n "$SERVER" ] || fail "set SERVER in $CONF (for example SERVER='http://nas.lan:8080')"
	SERVER=${SERVER%/}
	detect_cfw
	[ -n "$TOKEN" ] || pair
	api -o "$WORK/manifest" "$SERVER/api/handheld/manifest?cfw=$CFW&source=$SOURCE&fit=$FIT" ||
		fail "could not read the manifest (is the token still valid?)"
	layout=$(grep "^layout$TAB" "$WORK/manifest" | head -n 1)
	ROMS="$ROOT$(printf '%s' "$layout" | cut -f 3)"
	SAVES="$ROOT$(printf '%s' "$layout" | cut -f 4)"
	BYSYS=$(printf '%s' "$layout" | cut -f 5)
	GAMES=0 FAILED=0 UPLOADED=0 DOWNLOADED=0 CONFLICTS=0
	grep "^rom$TAB" "$WORK/manifest" >"$WORK/roms"
	while IFS=$TAB read -r _ uuid size rel; do
		rom=$(fetch_rom "$uuid" "$size" "$rel") || {
			say "  could not download $rel"
			FAILED=$((FAILED + 1))
			continue
		}
		state_put "$ROM_STATE" "$uuid" "$rom"
		GAMES=$((GAMES + 1))
		sync_save "$uuid" "$rom"
	done <"$WORK/roms"
	say "Oneirodex: $GAMES games on the handheld, $FAILED failed; saves up $UPLOADED, down $DOWNLOADED, conflicts $CONFLICTS."
}

main "$@"
