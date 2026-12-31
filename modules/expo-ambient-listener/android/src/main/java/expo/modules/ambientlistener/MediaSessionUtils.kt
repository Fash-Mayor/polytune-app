package expo.modules.ambientlistener

import android.app.AlarmManager
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.view.KeyEvent

object MediaSessionUtils {
  fun isNotificationAccessEnabled(context: Context): Boolean {
    val enabledListeners = Settings.Secure.getString(
      context.contentResolver,
      "enabled_notification_listeners",
    ) ?: return false

    val component = ComponentName(
      context,
      AmbientNotificationListenerService::class.java,
    ).flattenToString()

    return enabledListeners.split(":").any { it.contains(component) }
  }

  fun openNotificationAccessSettings(context: Context) {
    val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).apply {
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    context.startActivity(intent)
  }

  fun canScheduleExactAlarms(context: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true
    val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
    return alarmManager?.canScheduleExactAlarms() == true
  }

  fun openExactAlarmSettings(context: Context) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val packageUri = Uri.parse("package:${context.packageName}")
      try {
        val intent = Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, packageUri).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        return
      } catch (_: ActivityNotFoundException) {
        // Fall through to app details screen on OEMs missing the dedicated screen.
      } catch (_: Exception) {
        // Fall through to app details screen.
      }
      val fallback = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      context.startActivity(fallback)
    }
  }

  fun refreshActiveSessions(context: Context) {
    if (!isNotificationAccessEnabled(context)) return

    val sessionManager = context.getSystemService(Context.MEDIA_SESSION_SERVICE)
      as MediaSessionManager
    val componentName = ComponentName(context, AmbientNotificationListenerService::class.java)

    try {
      val controllers = sessionManager.getActiveSessions(componentName)
      updateFromControllers(controllers)
    } catch (_: SecurityException) {
      // Notification access not granted yet.
    }
  }

  fun updateFromControllers(controllers: List<MediaController>) {
    pickBestController(controllers)?.let { controller ->
      MediaSessionStateHolder.updateFromController(controller, null) {
        MediaEventDispatcher.dispatch()
      }
      MediaEventDispatcher.dispatch()
    }
  }

  fun togglePlayback(context: Context) {
    val controller = MediaSessionStateHolder.activeController
    if (controller != null) {
      val state = controller.playbackState?.state
      if (state == PlaybackState.STATE_PLAYING) {
        controller.transportControls.pause()
      } else {
        controller.transportControls.play()
      }
      return
    }

    dispatchMediaKey(context, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE)
  }

  fun pausePlayback(context: Context) {
    var controller = MediaSessionStateHolder.activeController
    if (controller == null) {
      refreshActiveSessions(context)
      controller = MediaSessionStateHolder.activeController
    }
    if (controller != null) {
      controller.transportControls.pause()
      return
    }
    dispatchMediaKey(context, KeyEvent.KEYCODE_MEDIA_PAUSE)
  }

  fun playPlayback(context: Context) {
    var controller = MediaSessionStateHolder.activeController
    if (controller == null) {
      refreshActiveSessions(context)
      controller = MediaSessionStateHolder.activeController
    }
    if (controller != null) {
      controller.transportControls.play()
      return
    }
    dispatchMediaKey(context, KeyEvent.KEYCODE_MEDIA_PLAY)
  }

  fun seekTo(context: Context, positionMs: Long): Map<String, Any?> {
    var controller = MediaSessionStateHolder.activeController
    if (controller == null) {
      refreshActiveSessions(context)
      controller = MediaSessionStateHolder.activeController
    }
    if (controller == null) {
      return mapOf(
        "supported" to false,
        "sought" to false,
        "reason" to "no_active_session",
      )
    }

    val playbackState = controller.playbackState
    val actions = playbackState?.actions ?: 0L
    if (
      playbackState != null &&
      actions != 0L &&
      (actions and PlaybackState.ACTION_SEEK_TO) == 0L
    ) {
      return mapOf(
        "supported" to false,
        "sought" to false,
        "reason" to "seek_not_supported",
      )
    }

    val clampedMs = positionMs.coerceAtLeast(0L)
    return try {
      controller.transportControls.seekTo(clampedMs)
      MediaSessionStateHolder.markOptimisticSeek(clampedMs)
      MediaEventDispatcher.dispatch(controller.packageName)
      mapOf(
        "supported" to true,
        "sought" to true,
      )
    } catch (_: Exception) {
      mapOf(
        "supported" to false,
        "sought" to false,
        "reason" to "seek_failed",
      )
    }
  }

  fun skipToNext(context: Context) {
    val controller = MediaSessionStateHolder.activeController
    if (controller != null) {
      controller.transportControls.skipToNext()
      return
    }
    dispatchMediaKey(context, KeyEvent.KEYCODE_MEDIA_NEXT)
  }

  fun skipToPrevious(context: Context) {
    val controller = MediaSessionStateHolder.activeController
    if (controller != null) {
      controller.transportControls.skipToPrevious()
      return
    }
    dispatchMediaKey(context, KeyEvent.KEYCODE_MEDIA_PREVIOUS)
  }

  private fun dispatchMediaKey(context: Context, keyCode: Int) {
    val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    val downEvent = KeyEvent(KeyEvent.ACTION_DOWN, keyCode)
    val upEvent = KeyEvent(KeyEvent.ACTION_UP, keyCode)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) {
      audioManager.dispatchMediaKeyEvent(downEvent)
      audioManager.dispatchMediaKeyEvent(upEvent)
    }
  }

  private fun pickBestController(controllers: List<MediaController>): MediaController? {
    if (controllers.isEmpty()) return null

    // maxByOrNull only compares one key, so two controllers tied on
    // playback-state priority (e.g. two paused apps) fell back to
    // whichever happened to come first in getActiveSessions()'s list.
    // That list order isn't a reliable "most recently used" signal once
    // nothing is actively playing, so a tie could surface a stale paused
    // app over one you paused a second ago. Break ties on each
    // controller's own playbackState.lastPositionUpdateTime instead - the
    // actual timestamp of when that session's state last changed - so
    // ties resolve to whichever app you touched most recently.
    return controllers.maxWithOrNull(
      compareBy<MediaController> { controller -> controllerPriority(controller) }
        .thenBy { controller -> controller.playbackState?.lastPositionUpdateTime ?: 0L }
    )
  }

  private fun controllerPriority(controller: MediaController): Int {
    return when (controller.playbackState?.state ?: PlaybackState.STATE_NONE) {
      PlaybackState.STATE_PLAYING -> 3
      PlaybackState.STATE_PAUSED -> 2
      else -> 1
    }
  }
}
