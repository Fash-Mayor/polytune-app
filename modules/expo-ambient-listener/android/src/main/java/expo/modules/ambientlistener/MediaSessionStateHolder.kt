package expo.modules.ambientlistener

import android.app.Notification
import android.graphics.Bitmap
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.PlaybackState
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Base64
import java.io.ByteArrayOutputStream

object MediaSessionStateHolder {
  @Volatile var title: String? = null
  @Volatile var artist: String? = null
  @Volatile var albumArtUri: String? = null
  @Volatile var isPlaying: Boolean = false
  @Volatile var canSeek: Boolean = true
  @Volatile var lastPositionMs: Long = 0
  @Volatile var lastPositionUpdateTimeMs: Long = 0
  @Volatile var activeController: MediaController? = null

  // Optimistic seek window: prevents stale pre-seek OS broadcasts from snapping
  // playback position backward during the 300-700ms Spotify/YTM buffer flush.
  @Volatile private var seekGuardUntilElapsedMs: Long = 0L
  @Volatile private var seekTargetMs: Long = 0L

  private const val SEEK_GUARD_MS = 900L
  private const val SEEK_CONFIRM_TOLERANCE_MS = 2500L

  // Handler for delayed art fetching
  private val handler = Handler(Looper.getMainLooper())
  private var retryRunnable: Runnable? = null

  // Most recent Notification seen for the CURRENT track, kept so paths that
  // only have a MediaController (the manual "resync" button, and the
  // system's OnActiveSessionsChangedListener) can still fall back to its
  // large icon - not just the auto-retry below. Without this, any app that
  // only ever attaches art to the notification's large icon (never to
  // MediaMetadata's bitmap/URI fields) could never recover art through
  // those paths, even though the service saw a usable icon earlier.
  // Scoped to `lastNotificationTitle == title` so a stale notification can
  // never leak the *previous* track's art onto a new one.
  @Volatile private var lastNotification: Notification? = null
  @Volatile private var lastNotificationTitle: String? = null

  private const val ART_RETRY_DELAY_MS = 600L
  // One-shot 600ms wasn't enough for apps that attach real MediaMetadata
  // art asynchronously, well after the initial notification post - this
  // gives ~3s of re-checking controller.metadata before giving up.
  private const val ART_RETRY_MAX_ATTEMPTS = 5

  fun updateFromController(
    controller: MediaController,
    notification: Notification? = null,
    retryAttempt: Int = 0,
    // Must stay the LAST parameter: callers invoke this with Kotlin's
    // trailing-lambda syntax (`updateFromController(controller, notif) { ... }`),
    // which only binds to a function-typed parameter when it's literally last.
    onRetryDispatch: (() -> Unit)? = null,
  ) {
    // 1. Cancel pending retries immediately to avoid race conditions if tracks are skipped rapidly
    retryRunnable?.let { handler.removeCallbacks(it) }
    retryRunnable = null

    activeController = controller
    val metadata = controller.metadata
    val playbackState = controller.playbackState

    // 2. Safely capture text updates
    val incomingTitle = metadata?.getString(MediaMetadata.METADATA_KEY_TITLE)
    val incomingArtist = metadata?.getString(MediaMetadata.METADATA_KEY_ARTIST)
      ?: metadata?.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST)

    val trackChanged = incomingTitle != null && incomingTitle != title
    title = incomingTitle ?: title
    artist = incomingArtist ?: artist

    if (notification != null) {
      lastNotification = notification
      lastNotificationTitle = title
    }
    val notificationForArt = if (lastNotificationTitle == title) lastNotification else null

    // 3. Smart Artwork Resolution Pipeline
    var artFound = false
    val artBitmap = metadata?.getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART)
      ?: metadata?.getBitmap(MediaMetadata.METADATA_KEY_ART)

    if (artBitmap != null) {
      albumArtUri = bitmapToDataUri(artBitmap)
      artFound = true
    } else {
      val artUriStr = metadata?.getString(MediaMetadata.METADATA_KEY_ALBUM_ART_URI)
        ?: metadata?.getString(MediaMetadata.METADATA_KEY_ART_URI)

      if (!artUriStr.isNullOrBlank()) {
        albumArtUri = artUriStr
        artFound = true
      } else {
        // Fallback: Check the (possibly cached) notification for a large icon bitmap
        val notifBitmap = extractBitmapFromNotification(notificationForArt)
        if (notifBitmap != null) {
          albumArtUri = bitmapToDataUri(notifBitmap)
          artFound = true
        } else if (trackChanged) {
          albumArtUri = null // Prevent leaking previous track's art
        }
      }
    }

    // 4. Delayed Auto-Fetch: If art is still missing, poll again - re-checks
    // controller.metadata fresh each time, since the player app may attach
    // real art to the MediaSession asynchronously after this first check.
    if (!artFound && !title.isNullOrBlank() && onRetryDispatch != null && retryAttempt < ART_RETRY_MAX_ATTEMPTS) {
      retryRunnable = Runnable {
        updateFromController(controller, null, retryAttempt + 1, onRetryDispatch)
        onRetryDispatch.invoke() // Send fresh event payload to React Native UI
      }
      handler.postDelayed(retryRunnable!!, ART_RETRY_DELAY_MS)
    }

    // 5. Commit playback states
    val state = playbackState?.state ?: PlaybackState.STATE_NONE
    val actions = playbackState?.actions ?: 0L
    canSeek = (actions == 0L) || ((actions and PlaybackState.ACTION_SEEK_TO) != 0L)
    if (trackChanged) {
      seekGuardUntilElapsedMs = 0L
    }
    // A track skip briefly reports STATE_BUFFERING/STATE_SKIPPING_TO_* before
    // settling back to STATE_PLAYING on the new track - treating only those
    // as "not playing" flashed the play/pause button to paused-and-back on
    // every skip. Only a genuine pause/stop should read as not-playing.
    isPlaying = when (state) {
      PlaybackState.STATE_PLAYING,
      PlaybackState.STATE_BUFFERING,
      PlaybackState.STATE_SKIPPING_TO_NEXT,
      PlaybackState.STATE_SKIPPING_TO_PREVIOUS,
      PlaybackState.STATE_SKIPPING_TO_QUEUE_ITEM -> true
      else -> false
    }

    val rawPosition = playbackState?.position
    val computedPosition = if (
      rawPosition != null &&
      rawPosition != PlaybackState.PLAYBACK_POSITION_UNKNOWN &&
      rawPosition >= 0L
    ) {
      val updateTime = playbackState.lastPositionUpdateTime
      if (state == PlaybackState.STATE_PLAYING && updateTime > 0L) {
        val elapsedSinceUpdate =
          (SystemClock.elapsedRealtime() - updateTime).coerceAtLeast(0L)
        val speed =
          if (playbackState.playbackSpeed > 0f) playbackState.playbackSpeed else 1f
        rawPosition + (elapsedSinceUpdate * speed).toLong()
      } else {
        rawPosition
      }
    } else if (trackChanged) {
      0L
    } else {
      lastPositionMs
    }
    if (trackChanged || !shouldIgnoreStalePosition(computedPosition)) {
      updatePosition(computedPosition)
    }
  }

  fun updateMetadata(
    trackTitle: String?,
    trackArtist: String?,
    artUri: String?,
    playing: Boolean?,
    positionMs: Long?,
  ) {
    val titleChanged = !trackTitle.isNullOrBlank() && trackTitle != title
    if (!trackTitle.isNullOrBlank()) title = trackTitle
    if (!trackArtist.isNullOrBlank()) artist = trackArtist

    if (!artUri.isNullOrBlank()) {
      albumArtUri = artUri
    } else if (titleChanged) {
      albumArtUri = null
    }

    if (titleChanged) {
      seekGuardUntilElapsedMs = 0L
    }

    if (playing != null) isPlaying = playing
    if (positionMs != null && positionMs >= 0) {
      if (titleChanged || !shouldIgnoreStalePosition(positionMs)) {
        updatePosition(positionMs)
      }
    }
  }

  fun markOptimisticSeek(positionMs: Long) {
    val clamped = positionMs.coerceAtLeast(0L)
    lastPositionMs = clamped
    lastPositionUpdateTimeMs = SystemClock.elapsedRealtime()
    seekTargetMs = clamped
    seekGuardUntilElapsedMs = lastPositionUpdateTimeMs + SEEK_GUARD_MS
  }

  private fun shouldIgnoreStalePosition(incomingPositionMs: Long): Boolean {
    val now = SystemClock.elapsedRealtime()
    if (now >= seekGuardUntilElapsedMs) return false
    val delta = kotlin.math.abs(incomingPositionMs - seekTargetMs)
    if (delta <= SEEK_CONFIRM_TOLERANCE_MS) {
      seekGuardUntilElapsedMs = 0L
      return false
    }
    return true
  }

  fun updatePosition(positionMs: Long) {
    lastPositionMs = positionMs.coerceAtLeast(0)
    lastPositionUpdateTimeMs = SystemClock.elapsedRealtime()
  }

  fun getCurrentPositionMs(): Long {
    val nowElapsed = SystemClock.elapsedRealtime()
    if (nowElapsed >= seekGuardUntilElapsedMs) {
      val playbackState = try {
        activeController?.playbackState
      } catch (_: Exception) {
        null
      }
      if (
        playbackState != null &&
        playbackState.position != PlaybackState.PLAYBACK_POSITION_UNKNOWN &&
        playbackState.position >= 0L
      ) {
        when (playbackState.state) {
          PlaybackState.STATE_PLAYING -> {
            if (playbackState.lastPositionUpdateTime > 0L) {
              val elapsedSinceUpdate =
                (nowElapsed - playbackState.lastPositionUpdateTime).coerceAtLeast(0L)
              val speed =
                if (playbackState.playbackSpeed > 0f) playbackState.playbackSpeed else 1f
              val livePosition =
                (playbackState.position + (elapsedSinceUpdate * speed).toLong()).coerceAtLeast(0L)
              lastPositionMs = livePosition
              lastPositionUpdateTimeMs = nowElapsed
              return livePosition
            }
          }
          PlaybackState.STATE_PAUSED,
          PlaybackState.STATE_BUFFERING,
          PlaybackState.STATE_STOPPED,
          PlaybackState.STATE_SKIPPING_TO_NEXT,
          PlaybackState.STATE_SKIPPING_TO_PREVIOUS,
          PlaybackState.STATE_SKIPPING_TO_QUEUE_ITEM -> {
            val clamped = playbackState.position.coerceAtLeast(0L)
            lastPositionMs = clamped
            lastPositionUpdateTimeMs = nowElapsed
            return clamped
          }
        }
      }
    }

    if (!isPlaying) return lastPositionMs
    val elapsed = (nowElapsed - lastPositionUpdateTimeMs).coerceAtLeast(0L)
    return (lastPositionMs + elapsed).coerceAtLeast(0L)
  }

  fun toEventMap(): Map<String, Any?> = mapOf(
    "title" to (title ?: ""),
    "artist" to (artist ?: "Unknown Artist"),
    "albumArt" to albumArtUri,
    "isPlaying" to isPlaying,
    "canSeek" to canSeek,
    "playbackPositionMs" to getCurrentPositionMs(),
  )

  private fun bitmapToDataUri(bitmap: Bitmap): String {
    val stream = ByteArrayOutputStream()
    bitmap.compress(Bitmap.CompressFormat.JPEG, 85, stream)
    val encoded = Base64.encodeToString(stream.toByteArray(), Base64.NO_WRAP)
    return "data:image/jpeg;base64,$encoded"
  }

  @Suppress("DEPRECATION")
  private fun extractBitmapFromNotification(notification: Notification?): Bitmap? {
    if (notification?.extras == null) return null
    return try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        notification.extras.getParcelable(Notification.EXTRA_LARGE_ICON, Bitmap::class.java)
      } else {
        notification.extras.getParcelable(Notification.EXTRA_LARGE_ICON) as? Bitmap
      }
    } catch (e: Exception) {
      null
    }
  }
}