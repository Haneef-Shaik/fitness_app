#!/bin/zsh
# QA-3.rest: reversible device settings for one run, sourced by phone-run.sh (never run on its own).
# Every setting is read first and the value written to the run log; the run restores it in the wrapper's trap (which also runs on a
# failure or an interruption); the log shows both values and "restored" or "MISMATCH". The saved values also go to a file outside the
# repo, and a run that finds that file (an earlier run was killed) restores them before it does anything else.
# This phone (OnePlus CPH2381, Android 14) refuses `settings put global|secure` from the shell (WRITE_SECURE_SETTINGS), so Reduce Motion
# ("Remove animations") and TalkBack are switched through the system Settings screens with the AP-2 view-tree driver and put back the
# same way; only the system time zone can be changed from the shell (`service call alarm 3`). Every value is read with `settings get`
# before and after, so the log shows what really changed. An unset animator scale (null) is the 1x default: the screen can only put
# back 1.0, and null and 1.0 are compared as equal.
#   DS_MODES: a comma list of watch (change nothing, only restore what a step switches itself), reduce-motion, timezone=<IANA zone>, talkback, light-theme is an app setting, not a device one.
# Only these settings are touched: the three global animation scales, auto_time_zone with the system time zone, and the two secure
# accessibility keys for TalkBack. Never a lock, a security or a verification setting.
DS_FILE=/private/tmp/fitlog-qa3rest/device-settings.pending
DS_KEYS_GLOBAL=(window_animation_scale transition_animation_scale animator_duration_scale auto_time_zone)
DS_KEYS_SECURE=(enabled_accessibility_services accessibility_enabled touch_exploration_enabled)
TALKBACK=com.google.android.marvin.talkback/com.google.android.marvin.talkback.TalkBackService

ds_log() { print -r -- "$(date -u +%FT%TZ) $*" | tee -a "${DS_LOG:-/dev/null}"; }
ds_get() { adb -s $S shell settings get $1 $2 </dev/null | tr -d '\r'; }                       # namespace key
ds_set() { if [[ $3 == null ]]; then adb -s $S shell settings delete $1 $2 >/dev/null 2>&1 </dev/null; else adb -s $S shell settings put $1 $2 "$3" >/dev/null 2>&1 </dev/null; fi; }
ds_tz() { adb -s $S shell getprop persist.sys.timezone </dev/null | tr -d '\r'; }

DRIVE="node $REPO/docs/evidence/AP-2/tools/drive.mjs"
DTAP="node $REPO/docs/evidence/QA-3.rest/tools/double-tap.mjs"
ds_home() { adb -s $S shell input keyevent KEYCODE_HOME; sleep 1; }
ds_scales() { local k; for k in window_animation_scale transition_animation_scale animator_duration_scale; do print -rn -- "$k=$(ds_get global $k) "; done; }
# Settings > Accessibility > Vision, then the named row (a plain tap: it is used while TalkBack is off).
# The Settings app is stopped first: a task left on another tab or page made the toggle miss in two runs on 20 Dec.
ds_vision() { adb -s $S shell am force-stop com.android.settings >/dev/null 2>&1; sleep 1; adb -s $S shell am start -a android.settings.ACCESSIBILITY_SETTINGS >/dev/null 2>&1; sleep 3; ${=DRIVE} tap "Vision" >/dev/null 2>&1; sleep 2; }
ds_remove_animations_toggle() { ds_vision; ${=DRIVE} tap "Remove animations" >/dev/null 2>&1; sleep 2; ds_home; }
# TalkBack is turned off the way a TalkBack user does it (see talkback-off.mjs); it reads the screen each time.
ds_talkback_off() {
  node $REPO/docs/evidence/QA-3.rest/tools/talkback-off.mjs >/dev/null 2>&1 && return 0
  # Last resort, and logged: stop the service from the package manager, then allow it again; the setting then reads as before.
  ds_log "TalkBack would not turn off from the screens; disabling and re-enabling the package"
  adb -s $S shell pm disable-user --user 0 com.google.android.marvin.talkback >/dev/null 2>&1; sleep 2
  adb -s $S shell pm enable --user 0 com.google.android.marvin.talkback >/dev/null 2>&1
}

ds_save() {
  mkdir -p /private/tmp/fitlog-qa3rest
  : > $DS_FILE
  for k in $DS_KEYS_GLOBAL; do print -r -- "global $k $(ds_get global $k)" >> $DS_FILE; done
  for k in $DS_KEYS_SECURE; do print -r -- "secure $k $(ds_get secure $k)" >> $DS_FILE; done
  print -r -- "tz tz $(ds_tz)" >> $DS_FILE
  ds_log "saved device settings: $(tr '\n' ';' < $DS_FILE)"
}

ds_same() { # <saved> <now>: an unset animation scale is the 1x default, and an empty list of services is an unset one
  [[ $1 == $2 || ( $1 == null && ( $2 == 1.0 || $2 == 0 || -z $2 ) ) ]]
}

ds_restore() {
  [[ -f $DS_FILE ]] || return 0
  local ns key value now bad=0 scales_were="$(ds_scales)"
  # The zone is the one thing the shell can set; the screens are put back the way they were found.
  while read -r -u3 ns key value; do
    [[ $ns == tz && -n $value ]] && adb -s $S shell service call alarm 3 s16 "$value" >/dev/null 2>&1
  done 3< $DS_FILE
  [[ $(ds_get secure enabled_accessibility_services) == *talkback* ]] && ds_talkback_off
  if [[ $(ds_get global transition_animation_scale) == 0* || $(ds_get global window_animation_scale) == 0* || $(ds_get global animator_duration_scale) == 0* ]]; then
    ds_remove_animations_toggle
  fi
  while read -r -u3 ns key value; do
    case $ns in tz) now=$(ds_tz) ;; *) now=$(ds_get $ns $key) ;; esac
    if ds_same "$value" "$now"; then ds_log "restored $ns $key = '$now' (saved '$value')"; else bad=1; ds_log "MISMATCH $ns $key: saved '$value', now '$now'"; fi
  done 3< $DS_FILE
  (( bad == 0 )) && rm -f $DS_FILE
  return $bad
}

# A run that was killed leaves its saved values: put them back before anything else.
ds_recover() { [[ -f $DS_FILE ]] && { ds_log "an earlier run left device settings changed; restoring them first"; ds_restore; } }

ds_apply() {
  local modes=${1:-} mode
  [[ -z $modes ]] && return 0
  # A saved file that is still here means an earlier restore did not finish: keep its values, they are the originals.
  [[ -f $DS_FILE ]] || ds_save
  for mode in ${(s:,:)modes}; do
    case $mode in
      reduce-motion)
        # The tap on the switch is sometimes missed (about one run in two on 20 Dec): try again, and only while the scales still read 1x,
        # so a switch that did flip is never flipped back.
        local try
        for try in 1 2 3; do
          ds_remove_animations_toggle
          sleep 1
          [[ $(ds_get global window_animation_scale) == 0* ]] && break
          ds_log "reduce-motion: attempt $try did not change the scales; trying again"
        done
        ds_log "reduce-motion: Settings > Accessibility > Vision > Remove animations switched on: $(ds_scales)"
        [[ $(ds_get global window_animation_scale) == 0* ]] || { ds_log "reduce-motion did not take effect"; return 2; } ;;
      timezone=*)
        [[ ${mode#timezone=} =~ ^[A-Za-z_]+(/[A-Za-z0-9_+-]+)*$ ]] || { ds_log "not a time zone name: ${mode#timezone=}"; return 2; }
        adb -s $S shell service call alarm 3 s16 "${mode#timezone=}" >/dev/null 2>&1
        ds_log "timezone: system zone now $(ds_tz) (asked for ${mode#timezone=}; auto_time_zone stays $(ds_get global auto_time_zone), the shell may not change it)"
        [[ $(ds_tz) == ${mode#timezone=} ]] || { ds_log "the time zone did not change"; return 2; } ;;
      watch) ds_log "watch: nothing changed now; whatever the run switches (TalkBack, animations) is put back and checked at the end" ;;
      talkback)
        node -e "import('$REPO/scripts/journeys/steps/talkback-tour.mjs').then(m=>m.turnTalkBackOn(m.driver('$S')))" >/dev/null 2>&1
        ds_log "talkback: enabled_accessibility_services now $(ds_get secure enabled_accessibility_services), touch_exploration $(ds_get secure touch_exploration_enabled)"
        [[ $(ds_get secure enabled_accessibility_services) == *talkback* ]] || { ds_log "TalkBack did not turn on"; return 2; }
        ds_home ;;
      *) ds_log "unknown device setting mode $mode"; return 2 ;;
    esac
  done
}
