package expo.modules.audiofocus

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * GOO-500: transient audio focus for the duration of a mic capture.
 *
 * expo-audio only requests focus on PLAYBACK paths and the PCM capture lib
 * creates its AudioRecord with no focus handling, so on Android a podcast keeps
 * playing into the take and the app never hears about a phone call silencing
 * the mic at the HAL. This module requests AUDIOFOCUS_GAIN_TRANSIENT while
 * recording (pausing other media) and forwards focus-change callbacks to JS so
 * the take can end honestly instead of producing an unexplained silent WAV.
 */
class AudioFocusModule : Module() {
  private var focusRequest: AudioFocusRequest? = null
  private var legacyListener: AudioManager.OnAudioFocusChangeListener? = null
  private var recordingCallback: AudioManager.AudioRecordingCallback? = null

  private val audioManager: AudioManager?
    get() = appContext.reactContext?.getSystemService(Context.AUDIO_SERVICE) as? AudioManager

  private fun changeTypeName(focusChange: Int): String = when (focusChange) {
    AudioManager.AUDIOFOCUS_LOSS -> "loss"
    AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> "transient-loss"
    AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> "transient-loss-duck"
    AudioManager.AUDIOFOCUS_GAIN -> "gain"
    else -> "unknown"
  }

  private val listener = AudioManager.OnAudioFocusChangeListener { focusChange ->
    sendEvent("onAudioFocusChange", mapOf("type" to changeTypeName(focusChange)))
  }

  override fun definition() = ModuleDefinition {
    Name("AudioFocus")

    Events("onAudioFocusChange")

    // Returns whether focus was GRANTED. A denial is not fatal — the take still
    // records — the caller just loses the pause-other-audio nicety.
    Function("requestTransientFocus") {
      val manager = audioManager ?: return@Function false
      abandonInternal(manager)
      registerSilenceCallback(manager)
      val granted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
          .setAudioAttributes(
            AudioAttributes.Builder()
              .setUsage(AudioAttributes.USAGE_MEDIA)
              .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
              .build()
          )
          .setOnAudioFocusChangeListener(listener)
          .build()
        focusRequest = request
        manager.requestAudioFocus(request)
      } else {
        legacyListener = listener
        @Suppress("DEPRECATION")
        manager.requestAudioFocus(
          listener,
          AudioManager.STREAM_MUSIC,
          AudioManager.AUDIOFOCUS_GAIN_TRANSIENT
        )
      }
      granted == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
    }

    Function("abandonFocus") {
      abandonInternal(audioManager)
      null
    }

    // React Native reports both display-off and app switches as background on
    // Android. PowerManager is the platform signal that separates them.
    Function("isDisplayInteractive") {
      val power = appContext.reactContext?.getSystemService(Context.POWER_SERVICE) as? android.os.PowerManager
      power?.isInteractive ?: true
    }

    OnDestroy {
      abandonInternal(audioManager)
    }
  }

  /**
   * A focus request DENIED mid-call never enters the focus stack, so its
   * listener receives no callbacks ever — no loss event can announce that the
   * HAL is silencing our capture. The recording-config callback is the honest
   * signal for that ordering: API 29+ reports isClientSilenced per client, and
   * a transition into "every capture client silenced" emits 'silenced'.
   * Pre-29 has no such API; that gap is documented on the ticket.
   */
  private fun registerSilenceCallback(manager: AudioManager) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
    if (recordingCallback != null) return
    val callback = object : AudioManager.AudioRecordingCallback() {
      private var wasSilenced = false
      override fun onRecordingConfigChanged(
        configs: MutableList<android.media.AudioRecordingConfiguration>
      ) {
        // Non-system callers only see their own capture clients here.
        val silenced = configs.isNotEmpty() && configs.all { it.isClientSilenced }
        if (silenced && !wasSilenced) {
          sendEvent("onAudioFocusChange", mapOf("type" to "silenced"))
        }
        wasSilenced = silenced
      }
    }
    manager.registerAudioRecordingCallback(
      callback,
      android.os.Handler(android.os.Looper.getMainLooper())
    )
    recordingCallback = callback
  }

  // Accepts a null manager (react context already torn down): the system-level
  // deregistrations are impossible without it, but our references are always
  // cleared so the module never retains the callback or request objects.
  private fun abandonInternal(manager: AudioManager?) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val request = focusRequest
      if (request != null && manager != null) {
        manager.abandonAudioFocusRequest(request)
      }
      focusRequest = null
    } else {
      val focusListener = legacyListener
      if (focusListener != null && manager != null) {
        @Suppress("DEPRECATION")
        manager.abandonAudioFocus(focusListener)
      }
      legacyListener = null
    }
    val callback = recordingCallback
    if (callback != null && manager != null) {
      manager.unregisterAudioRecordingCallback(callback)
    }
    recordingCallback = null
  }
}
