// Voice messages (DESIGN.md §48, ANDROID.md §109): the recorder the composer's Record audio opens, as the web's
// (web/src/views/room/voice.ts) on a phone: a sheet with the state, the time against the 10-minute limit, the sound
// level as bars, and Cancel, Start / Pause / Resume and Send. It records with MediaRecorder, Ogg/Opus from Android 10
// (AAC in MP4 before), into the outbox's folder, and Send hands the file to the room as a message of its own.
package chirkle.android.feature.room

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import chirkle.android.data.lib.Strings
import chirkle.android.data.model.LocalFile
import chirkle.android.ui.Chirkle
import chirkle.android.ui.ChirkleIcons
import chirkle.android.ui.ChirkleSheet
import java.io.File
import kotlinx.coroutines.delay
import kotlin.math.sqrt

/** What records: MediaRecorder in the app, a stand-in in the tests. */
interface VoiceRecording {
    /** Start recording into [file]; throws if the microphone can't be started. */
    fun start(file: File)
    fun pause()
    fun resume()
    /** Stop, keeping the file; false if nothing usable was recorded. */
    fun stop(): Boolean
    /** Stop and let go of the microphone, the file left as it is (the caller deletes it). */
    fun release()
    /** How loud it has been since the last call, 0–1. */
    fun level(): Float
}

object VoiceRecorders {
    /** The longest recording: 10 minutes, as on the web (about 2.4 MB at 32 kbit/s, far under the 20 MB per file). */
    const val MAX_SECONDS = 600.0
    /** Under this, Send stays disabled. */
    const val MIN_SECONDS = 1.0

    /** Ogg/Opus from Android 10 (the web's ".ogg" too); AAC in MP4 before, as Safari records. */
    val ogg: Boolean get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
    val extension: String get() = if (ogg) "ogg" else "m4a"
    val type: String get() = if (ogg) "audio/ogg" else "audio/mp4"
    /** The file's name, which the web and the app show as "Voice message" (isVoiceMessage). */
    val fileName: String get() = "${Strings.VOICE_MESSAGE_FILE}.$extension"

    /** Milliseconds, for the recorder's time; the tests put the test clock here. */
    var clock: () -> Long = SystemClock::elapsedRealtime

    /** Made for each recording; the tests put a stand-in here. */
    var factory: (Context) -> VoiceRecording = ::MediaVoiceRecording
}

/** Records the microphone with MediaRecorder, mono at 32 kbit/s. */
class MediaVoiceRecording(private val context: Context) : VoiceRecording {
    private var recorder: MediaRecorder? = null

    override fun start(file: File) {
        val r = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) MediaRecorder(context) else @Suppress("DEPRECATION") MediaRecorder()
        recorder = r
        try {
            r.setAudioSource(MediaRecorder.AudioSource.MIC)
            if (VoiceRecorders.ogg) {
                r.setOutputFormat(MediaRecorder.OutputFormat.OGG)
                r.setAudioEncoder(MediaRecorder.AudioEncoder.OPUS)
                r.setAudioSamplingRate(48_000)
            } else {
                r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
                r.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
                r.setAudioSamplingRate(44_100)
            }
            r.setAudioChannels(1)
            r.setAudioEncodingBitRate(32_000)
            r.setOutputFile(file.path)
            r.prepare()
            r.start()
        } catch (e: Exception) {
            r.release()
            recorder = null
            throw e
        }
    }

    override fun pause() {
        runCatching { recorder?.pause() }
    }

    override fun resume() {
        runCatching { recorder?.resume() }
    }

    override fun stop(): Boolean {
        val r = recorder ?: return false
        recorder = null
        // stop() throws when nothing was recorded.
        return try {
            r.stop()
            true
        } catch (_: RuntimeException) {
            false
        } finally {
            r.release()
        }
    }

    override fun release() {
        recorder?.let { r ->
            runCatching { r.stop() }
            r.release()
        }
        recorder = null
    }

    // The loudest sample since the last call; its square root, so quiet speech still shows.
    override fun level(): Float = sqrt((recorder?.let { runCatching { it.maxAmplitude }.getOrDefault(0) } ?: 0) / 32_767f).coerceIn(0f, 1f)
}

private enum class Mode { Idle, Asking, Recording, Paused, Full, Stopped, Denied }

/** Seconds per level bar, and how many show (the newest on the right). */
private const val TICK = 0.1
private const val BARS = 48

/** The record button's red, one in both themes as on the web (the theme's error colour is too pale at night). */
private val RecordRed = Color(0xFFE0393E)

private fun clock(seconds: Double): String {
    val s = seconds.toInt()
    return "%d:%02d".format(s / 60, s % 60)
}

/**
 * The recorder sheet. It opens ready, not recording: the microphone permission is asked for on Start. Send sends what
 * was recorded at once ([send]: false if the room refused it, which keeps it here to try again); Cancel, the back
 * button or a tap outside throw it away. Leaving the app pauses it.
 */
@Composable
fun VoiceRecorderSheet(file: () -> File, send: (LocalFile) -> Boolean, onClose: () -> Unit) {
    val context = LocalContext.current
    var mode by remember { mutableStateOf(Mode.Idle) }
    var seconds by remember { mutableStateOf(0.0) }
    var levels by remember { mutableStateOf(emptyList<Float>()) }
    // A sentence saying what went wrong (a string resource), or 0.
    var error by remember { mutableStateOf(0) }
    var settings by remember { mutableStateOf(false) }
    val state = remember { object { var recording: VoiceRecording? = null; var out: File? = null; var ready: LocalFile? = null; var sent = false } }

    fun discard() {
        state.recording?.release()
        state.recording = null
        if (!state.sent) state.out?.let { f -> f.delete(); f.parentFile?.takeIf { it.list().isNullOrEmpty() }?.delete() }
    }
    fun close() {
        discard()
        onClose()
    }
    fun start() {
        val out = file()
        val rec = VoiceRecorders.factory(context)
        try {
            rec.start(out)
        } catch (_: Exception) {
            out.delete()
            mode = Mode.Denied
            error = R.string.voice_failed
            return
        }
        state.recording = rec
        state.out = out
        mode = Mode.Recording
    }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) start() else {
            mode = Mode.Denied
            error = R.string.voice_blocked
            settings = true
        }
    }
    fun toggle() {
        when (mode) {
            Mode.Idle -> {
                mode = Mode.Asking
                if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) start()
                else permission.launch(Manifest.permission.RECORD_AUDIO)
            }
            Mode.Recording -> { state.recording?.pause(); mode = Mode.Paused }
            Mode.Paused -> { state.recording?.resume(); mode = Mode.Recording }
            else -> {}
        }
    }
    fun finish() {
        val ready = state.ready ?: run {
            val rec = state.recording ?: return
            val out = state.out ?: return
            state.recording = null
            if (!rec.stop()) {
                rec.release()
                mode = Mode.Stopped
                error = R.string.voice_failed
                return
            }
            LocalFile(out.path, VoiceRecorders.fileName, VoiceRecorders.type, out.length()).also { state.ready = it }
        }
        if (send(ready)) {
            state.sent = true
            onClose()
        } else {
            mode = Mode.Stopped
            error = R.string.voice_couldnt_send
        }
    }

    // The clock and the levels, every 0.1 s while recording (a delay, not the frame clock: a frame loop would keep the
    // UI from ever being idle).
    LaunchedEffect(mode) {
        if (mode != Mode.Recording) return@LaunchedEffect
        var last = VoiceRecorders.clock()
        while (true) {
            delay((TICK * 1000).toLong())
            val now = VoiceRecorders.clock()
            seconds = (seconds + (now - last) / 1000.0).coerceAtMost(VoiceRecorders.MAX_SECONDS)
            last = now
            levels = (levels + (state.recording?.level() ?: 0f)).takeLast(BARS)
            if (seconds >= VoiceRecorders.MAX_SECONDS) {
                state.recording?.pause()
                mode = Mode.Full
            }
        }
    }
    // Out of sight (another app, the screen off), it pauses: Android stops giving a background app the microphone.
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, e ->
            if (e == Lifecycle.Event.ON_STOP && mode == Mode.Recording) {
                state.recording?.pause()
                mode = Mode.Paused
            }
        }
        lifecycle.addObserver(observer)
        onDispose {
            lifecycle.removeObserver(observer)
            discard()
        }
    }

    ChirkleSheet(onDismiss = ::close) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.voice_message), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                IconButton(onClick = ::close) { Icon(ChirkleIcons.Close, contentDescription = stringResource(R.string.voice_cancel)) }
            }
            Spacer(Modifier.height(8.dp))
            // The stage: the state, the time, the levels.
            Column(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(MaterialTheme.colorScheme.surfaceContainerHigh).padding(16.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                val recording = mode == Mode.Recording
                val stateColor = if (recording) MaterialTheme.colorScheme.error else Chirkle.colors.muted
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }) {
                    Box(Modifier.size(8.dp).clip(CircleShape).background(if (recording) MaterialTheme.colorScheme.error else Chirkle.colors.dim))
                    Spacer(Modifier.width(7.dp))
                    Text(
                        when (mode) {
                            Mode.Idle -> stringResource(R.string.voice_ready)
                            Mode.Asking -> stringResource(R.string.voice_waiting)
                            Mode.Recording -> stringResource(R.string.voice_recording)
                            Mode.Paused -> stringResource(R.string.voice_paused)
                            Mode.Full -> stringResource(R.string.voice_limit_reached, (VoiceRecorders.MAX_SECONDS / 60).toInt())
                            Mode.Stopped -> stringResource(R.string.voice_microphone_stopped)
                            Mode.Denied -> stringResource(R.string.voice_no_microphone)
                        },
                        color = stateColor,
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
                Row(verticalAlignment = Alignment.Bottom) {
                    Text(clock(seconds), fontSize = 36.sp, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.displaySmall.copy(fontFeatureSettings = "tnum"))
                    Text(" " + stringResource(R.string.voice_out_of, clock(VoiceRecorders.MAX_SECONDS)), color = Chirkle.colors.dim, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(bottom = 7.dp))
                }
                Spacer(Modifier.height(8.dp))
                // One bar per 0.1 s, the newest on the right; not yet recorded, a dotted line.
                Row(Modifier.fillMaxWidth().height(44.dp).clearAndSetSemantics {}, horizontalArrangement = Arrangement.spacedBy(2.dp), verticalAlignment = Alignment.CenterVertically) {
                    val empty = BARS - levels.size
                    val on = if (recording) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.primary.copy(alpha = 0.55f)
                    for (i in 0 until BARS) {
                        val v = if (i < empty) null else levels[i - empty]
                        Box(
                            Modifier.weight(1f)
                                .then(if (v == null) Modifier.height(3.dp) else Modifier.fillMaxHeight(v.coerceAtLeast(0.07f)))
                                .clip(RoundedCornerShape(2.dp))
                                .background(if (v == null) Chirkle.colors.border else on),
                        )
                    }
                }
            }
            if (error != 0) {
                Text(stringResource(error), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(top = 10.dp).semantics { liveRegion = LiveRegionMode.Polite })
                if (settings) {
                    TextButton(onClick = {
                        context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)))
                    }) { Text(stringResource(R.string.voice_open_settings)) }
                }
            }
            Spacer(Modifier.height(16.dp))
            // Cancel, the big Start / Pause / Resume, Send, each with its caption.
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly, verticalAlignment = Alignment.Top) {
                Control(stringResource(R.string.room_cancel)) {
                    FilledIconButton(
                        onClick = ::close,
                        modifier = Modifier.padding(vertical = 8.dp).size(48.dp),
                        colors = IconButtonDefaults.filledIconButtonColors(containerColor = MaterialTheme.colorScheme.surfaceContainerHighest, contentColor = MaterialTheme.colorScheme.onSurface),
                    ) { Icon(ChirkleIcons.Delete, contentDescription = stringResource(R.string.room_cancel)) }
                }
                val (label, caption) = when (mode) {
                    Mode.Recording -> stringResource(R.string.voice_pause_recording) to stringResource(R.string.voice_pause)
                    Mode.Idle, Mode.Asking, Mode.Denied -> stringResource(R.string.voice_start_recording) to stringResource(R.string.voice_start)
                    else -> stringResource(R.string.voice_resume_recording) to stringResource(R.string.voice_resume)
                }
                Control(caption) {
                    FilledIconButton(
                        onClick = ::toggle,
                        enabled = mode == Mode.Idle || mode == Mode.Recording || mode == Mode.Paused,
                        modifier = Modifier.size(64.dp),
                        colors = IconButtonDefaults.filledIconButtonColors(containerColor = RecordRed, contentColor = Color.White, disabledContainerColor = RecordRed.copy(alpha = 0.4f), disabledContentColor = Color.White),
                    ) { Icon(if (mode == Mode.Recording) ChirkleIcons.Pause else ChirkleIcons.Mic, contentDescription = label, modifier = Modifier.size(28.dp)) }
                }
                Control(stringResource(R.string.room_send)) {
                    FilledIconButton(
                        onClick = ::finish,
                        enabled = (seconds >= VoiceRecorders.MIN_SECONDS && (state.recording != null || state.ready != null)) && mode != Mode.Asking,
                        modifier = Modifier.padding(vertical = 8.dp).size(48.dp),
                    ) { Icon(ChirkleIcons.Send, contentDescription = stringResource(R.string.voice_send)) }
                }
            }
        }
    }
}

/** A round button with its caption under it (the caption is for the eye: the button has its own name). */
@Composable
private fun Control(caption: String, button: @Composable () -> Unit) {
    Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.width(88.dp)) {
        button()
        Spacer(Modifier.height(6.dp))
        Text(caption, style = MaterialTheme.typography.labelMedium, color = Chirkle.colors.muted, textAlign = TextAlign.Center, modifier = Modifier.clearAndSetSemantics {})
    }
}

/** Can this device record (does it have a microphone)? Record audio is in the menu only if so. */
fun canRecord(context: Context): Boolean = context.packageManager.hasSystemFeature(PackageManager.FEATURE_MICROPHONE)
