#!/bin/zsh
# QA-3.rest: reversible device settings for one run, sourced by phone-run.sh (never run on its own).
# Every setting is read first and the value written to the run log; the run restores it in the wrapper's trap (which also runs on a
# failure or an interruption); the log shows both values and "restored" or "MISMATCH". The saved values also go to a file outside the
# repo, and a run that finds that file (an earlier run was killed) restores them before it does anything else.
#   DS_MODES: a comma list of reduce-motion, timezone=<IANA zone>, talkback, light-theme is an app setting, not a device one.
# Only these settings are touched: the three global animation scales, auto_time_zone with the system time zone, and the two secure
# accessibility keys for TalkBack. Never a lock, a security or a verification setting.
DS_FILE=/private/tmp/fitlog-qa3rest/device-settings.pending
DS_KEYS_GLOBAL=(window_animation_scale transition_animation_scale animator_duration_scale auto_time_zone)
DS_KEYS_SECURE=(enabled_accessibility_services accessibility_enabled touch_exploration_enabled)
TALKBACK=com.google.android.marvin.talkback/com.google.android.marvin.talkback.TalkBackService

ds_log() { print -r -- "$(date -u +%FT%TZ) $*" | tee -a "${DS_LOG:-/dev/null}"; }
ds_get() { adb -s $S shell settings get $1 $2 | tr -d '\r'; }                       # namespace key
ds_set() { if [[ $3 == null ]]; then adb -s $S shell settings delete $1 $2 >/dev/null; else adb -s $S shell settings put $1 $2 "$3" >/dev/null; fi; }
ds_tz() { adb -s $S shell getprop persist.sys.timezone | tr -d '\r'; }

ds_save() {
  mkdir -p /private/tmp/fitlog-qa3rest
  : > $DS_FILE
  for k in $DS_KEYS_GLOBAL; do print -r -- "global $k $(ds_get global $k)" >> $DS_FILE; done
  for k in $DS_KEYS_SECURE; do print -r -- "secure $k $(ds_get secure $k)" >> $DS_FILE; done
  print -r -- "tz tz $(ds_tz)" >> $DS_FILE
  ds_log "saved device settings: $(tr '\n' ';' < $DS_FILE)"
}

ds_restore() {
  [[ -f $DS_FILE ]] || return 0
  while read -r ns key value; do
    case $ns in
      tz) [[ -n $value ]] && adb -s $S shell service call alarm 3 s16 "$value" >/dev/null 2>&1 ;;
      *) ds_set $ns $key "$value" ;;
    esac
  done < $DS_FILE
  local bad=0
  while read -r ns key value; do
    local now
    case $ns in tz) now=$(ds_tz) ;; *) now=$(ds_get $ns $key) ;; esac
    if [[ $now != $value ]]; then bad=1; ds_log "MISMATCH $ns $key: saved '$value', now '$now'"; else ds_log "restored $ns $key = '$now'"; fi
  done < $DS_FILE
  (( bad == 0 )) && rm -f $DS_FILE
  return $bad
}

# A run that was killed leaves its saved values: put them back before anything else.
ds_recover() { [[ -f $DS_FILE ]] && { ds_log "an earlier run left device settings changed; restoring them first"; ds_restore; } }

ds_apply() {
  local modes=${1:-}
  [[ -z $modes ]] && return 0
  ds_save
  for mode in ${(s:,:)modes}; do
    case $mode in
      reduce-motion)
        for k in window_animation_scale transition_animation_scale animator_duration_scale; do ds_set global $k 0; done
        ds_log "reduce-motion: animation scales set to 0 (window $(ds_get global window_animation_scale), transition $(ds_get global transition_animation_scale), animator $(ds_get global animator_duration_scale))" ;;
      timezone=*)
        ds_set global auto_time_zone 0
        adb -s $S shell service call alarm 3 s16 "${mode#timezone=}" >/dev/null 2>&1
        ds_log "timezone: auto_time_zone $(ds_get global auto_time_zone), system zone now $(ds_tz) (asked for ${mode#timezone=})" ;;
      talkback)
        local cur=$(ds_get secure enabled_accessibility_services)
        [[ $cur == null || -z $cur ]] && cur= || cur="$cur:"
        ds_set secure enabled_accessibility_services "${cur}${TALKBACK}"
        ds_set secure accessibility_enabled 1
        ds_log "talkback: enabled_accessibility_services now $(ds_get secure enabled_accessibility_services)" ;;
      *) ds_log "unknown device setting mode $mode"; return 2 ;;
    esac
  done
}
