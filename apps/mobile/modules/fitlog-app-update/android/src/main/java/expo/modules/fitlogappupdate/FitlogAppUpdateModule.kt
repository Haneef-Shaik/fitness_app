package expo.modules.fitlogappupdate

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.IntentSender
import android.net.Uri
import com.google.android.play.core.appupdate.AppUpdateInfo
import com.google.android.play.core.appupdate.AppUpdateManager
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.appupdate.AppUpdateOptions
import com.google.android.play.core.install.model.AppUpdateType
import com.google.android.play.core.install.model.UpdateAvailability
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Asks Google Play whether it has a newer release of this app for this account, and runs Play's own full-screen update
 * (docs/release/UPDATE-NOTICE.md). When Play cannot answer, `check` rejects with a fixed code: nothing from Play's own error
 * text reaches a log.
 */
class FitlogAppUpdateModule : Module() {
  /** The `start` that is waiting for Play's screen to close. */
  private var pending: Promise? = null

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("FitlogAppUpdate")

    // An update that was started and then left half way counts as offered, so the member can carry on with it.
    AsyncFunction("check") { promise: Promise ->
      AppUpdateManagerFactory.create(context).appUpdateInfo
        .addOnSuccessListener { info ->
          val offered = info.updateAvailability()
          promise.resolve(
            offered == UpdateAvailability.UPDATE_AVAILABLE ||
              offered == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS
          )
        }
        .addOnFailureListener { promise.reject(CodedException("ERR_UPDATE_CHECK", "Google Play did not answer", null)) }
    }

    // Play's answer is good for one start only, so it is asked again here rather than kept from `check`.
    // Everything that touches `pending` runs on the main thread: this body, Play's listeners and the activity result.
    AsyncFunction("start") { promise: Promise ->
      finish(FAILED)
      pending = promise
      AppUpdateManagerFactory.create(context).let { manager ->
        manager.appUpdateInfo
          .addOnSuccessListener { info -> if (pending === promise && !open(manager, info)) finish(FAILED) }
          .addOnFailureListener { if (pending === promise) finish(FAILED) }
      }
    }.runOnQueue(Queues.MAIN)

    // Read here and not through `startUpdateFlow`, whose task never ends when Play's screen reports a failed update.
    OnActivityResult { _, result ->
      if (result.requestCode == REQUEST_CODE) {
        finish(
          when (result.resultCode) {
            Activity.RESULT_OK -> "accepted"
            Activity.RESULT_CANCELED -> "cancelled"
            else -> FAILED
          }
        )
      }
    }

    // The id of the running app: the Play build's differs from the one in app.config.ts.
    AsyncFunction("openStore") {
      val page = Uri.parse("market://details?id=${context.packageName}")
      context.startActivity(Intent(Intent.ACTION_VIEW, page).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
  }

  private fun finish(result: String) {
    pending?.resolve(result)
    pending = null
  }

  /** Opens Play's full-screen update. False when Play will not run it, or when there is no screen to run it over. */
  private fun open(manager: AppUpdateManager, info: AppUpdateInfo): Boolean {
    val activity = appContext.currentActivity
    if (activity == null || activity.isFinishing || activity.isDestroyed) return false
    return try {
      val options = AppUpdateOptions.newBuilder(AppUpdateType.IMMEDIATE).build()
      manager.startUpdateFlowForResult(info, activity, options, REQUEST_CODE)
    } catch (refused: IntentSender.SendIntentException) {
      false
    } catch (refused: RuntimeException) {
      false
    }
  }

  private companion object {
    const val REQUEST_CODE = 0x4657
    const val FAILED = "failed"
  }
}
