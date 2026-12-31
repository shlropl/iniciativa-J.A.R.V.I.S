package com.ultron.phone

import android.annotation.SuppressLint
import android.app.Activity
import android.app.Notification
import android.app.PendingIntent
import android.app.RemoteInput
import android.content.ComponentName
import android.content.Intent
import android.content.res.Resources
import android.graphics.Bitmap
import android.media.MediaMetadata
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Base64
import androidx.core.app.NotificationCompat
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.ByteArrayOutputStream

@InvokeArg
class ReplyArgs {
    var key: String = ""
    var text: String = ""
}

@InvokeArg
class MediaArgs {
    var have: String = "" // the song whose cover the page already has
    var act: String = "" // play, pause, next, previous, seek, or one of the app's own [extras]
    var to: Long = 0 // seek: milliseconds
}

/**
 * Your notifications, for frontend/src/lib/notices.ts: read when you ask, answered after your yes.
 * Android shows its own page to allow it, the first time you ask. Nothing is stored and no AI sees them.
 */
@TauriPlugin
class NoticePlugin(private val activity: Activity) : Plugin(activity) {
    private val me = ComponentName(activity, NoticeService::class.java)

    /** state: old (Android 7.0), off (not allowed yet), waking (allowed, not connected yet), ready. With ready: what is waiting, newest first. */
    @Command
    fun list(invoke: Invoke) {
        val allowed = allowed()
        val service = NoticeService.on
        val state = when {
            Build.VERSION.SDK_INT < Build.VERSION_CODES.N_MR1 -> "old"
            !allowed -> "off"
            service == null -> "waking"
            else -> "ready"
        }
        val items = JSArray()
        if (state == "ready") service?.waiting().orEmpty().sortedByDescending { it.postTime }.forEach { n -> notice(n)?.let(items::put) }
        // Android can drop the connection, for one after an update of Ultron.
        if (state == "waking") NotificationListenerService.requestRebind(me)
        invoke.resolve(JSObject().apply { put("state", state); put("items", items) })
    }

    private fun allowed() = Settings.Secure.getString(activity.contentResolver, "enabled_notification_listeners").orEmpty()
        .split(':').any { ComponentName.unflattenFromString(it) == me }

    /** What plays now, in any app, and its buttons: the same as the player in Android's notification bar. Android ties it to the same permission. */
    @Command
    fun media(invoke: Invoke) {
        val a = invoke.parseArgs(MediaArgs::class.java)
        val answer = { state: String -> invoke.resolve(JSObject().apply { put("state", state) }) }
        if (!allowed()) return answer("off")
        val all = try { (activity.getSystemService(Activity.MEDIA_SESSION_SERVICE) as MediaSessionManager).getActiveSessions(me) } catch (_: SecurityException) { return answer("off") }
        val one = all.firstOrNull { it.playbackState?.state == PlaybackState.STATE_PLAYING } ?: all.firstOrNull { it.metadata != null } ?: return answer("none")
        when (a.act) {
            "play" -> one.transportControls.play()
            "pause" -> one.transportControls.pause()
            "next" -> one.transportControls.skipToNext()
            "previous" -> one.transportControls.skipToPrevious()
            "seek" -> one.transportControls.seekTo(a.to)
            "" -> {}
            else -> one.playbackState?.customActions?.firstOrNull { it.action == a.act }?.let { one.transportControls.sendCustomAction(it, it.extras) }
        }
        val m = one.metadata
        val now = one.playbackState
        val title = m?.getString(MediaMetadata.METADATA_KEY_TITLE).orEmpty()
        val artist = (m?.getString(MediaMetadata.METADATA_KEY_ARTIST) ?: m?.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST)).orEmpty()
        val cover = m?.getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART) ?: m?.getBitmap(MediaMetadata.METADATA_KEY_ART) ?: m?.getBitmap(MediaMetadata.METADATA_KEY_DISPLAY_ICON)
        val key = "${one.packageName}|$title|$artist|${cover != null}"
        val playing = now?.state == PlaybackState.STATE_PLAYING
        val since = if (playing) ((SystemClock.elapsedRealtime() - now!!.lastPositionUpdateTime) * now.playbackSpeed).toLong() else 0
        invoke.resolve(JSObject().apply {
            put("state", "ready"); put("key", key); put("app", label(one.packageName)); put("title", title); put("artist", artist); put("playing", playing)
            put("position", ((now?.position ?: 0) + since).coerceAtLeast(0)); put("duration", (m?.getLong(MediaMetadata.METADATA_KEY_DURATION) ?: 0).coerceAtLeast(0))
            // The app's own buttons, such as like and shuffle.
            put("extras", JSArray().apply { now?.customActions.orEmpty().forEach { x -> put(JSObject().apply { put("id", x.action); put("name", x.name.toString()) }) } })
            if (cover != null && key != a.have) put("cover", small(cover))
        })
    }

    private fun small(b: Bitmap): String {
        val size = 320f / maxOf(b.width, b.height, 320)
        val out = ByteArrayOutputStream()
        Bitmap.createScaledBitmap(b, (b.width * size).toInt().coerceAtLeast(1), (b.height * size).toInt().coerceAtLeast(1), true).compress(Bitmap.CompressFormat.JPEG, 82, out)
        return Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
    }

    /** Android's own page: only you can allow it there. */
    @Command
    fun allow(invoke: Invoke) {
        val all = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
        val one = Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS).putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, me.flattenToString())
        try {
            activity.startActivity(if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) one else all)
        } catch (_: Exception) {
            activity.startActivity(all)
        }
        invoke.resolve()
    }

    /** Answers a message the way its own Reply button does. */
    @Command
    fun reply(invoke: Invoke) {
        val a = invoke.parseArgs(ReplyArgs::class.java)
        val n = NoticeService.on?.waiting().orEmpty().find { it.key == a.key }
        val (send, box) = n?.let { answer(it.notification) } ?: return invoke.reject("gone")
        if (a.text.isBlank() || PilotRules.blocked(n.packageName, label(n.packageName))) return invoke.reject("no")
        val words = Intent().also { RemoteInput.addResultsToIntent(arrayOf(box), it, Bundle().apply { putCharSequence(box.resultKey, a.text) }) }
        try {
            send.send(activity, 0, words)
            invoke.resolve()
        } catch (_: PendingIntent.CanceledException) {
            invoke.reject("gone")
        }
    }

    private fun notice(n: StatusBarNotification): JSObject? {
        val it = n.notification
        val e = it.extras
        // Not Android's own hints; bank and password apps stay private, as with Pilot.
        if (n.packageName == activity.packageName || n.packageName == "android" || PilotRules.blocked(n.packageName, label(n.packageName)) || !NoticeRules.worthReading(it.flags, it.category)) return null
        val talk = NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(it)
        // Messages without a sender are your own.
        val lines = talk?.messages.orEmpty().filter { m -> m.person != null }.takeLast(3).mapNotNull { m -> m.text?.toString() }
        val text = lines.joinToString(". ").ifBlank { (e.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: e.getCharSequence(Notification.EXTRA_TEXT))?.toString().orEmpty() }
        val who = (e.getCharSequence(Notification.EXTRA_TITLE) ?: talk?.conversationTitle)?.toString().orEmpty()
        if (who.isBlank() && text.isBlank()) return null
        val app = label(n.packageName)
        // Then the title is only the app's name, and nobody can say who wrote.
        val hidden = Build.VERSION.SDK_INT >= 35 && NoticeRules.isHidden(text, placeholder(), talk?.messages.orEmpty().map { m -> m.person?.name })
        return JSObject().apply {
            put("key", n.key)
            put("app", app)
            put("who", if (hidden) "" else who.take(80))
            put("text", if (hidden || NoticeRules.hasCode("$who $text")) "" else text.take(600))
            put("hidden", hidden)
            put("code", NoticeRules.hasCode("$who $text"))
            put("chat", talk != null || it.category == Notification.CATEGORY_MESSAGE)
            put("canReply", !hidden && answer(it) != null)
        }
    }

    /** What Android 15 and newer put in place of a message they hide from other apps, in the phone's own language. */
    @SuppressLint("DiscouragedApi") // Android has no public name for it
    private fun placeholder(): String = try {
        val android = Resources.getSystem()
        android.getString(android.getIdentifier("redacted_notification_message", "string", "android"))
    } catch (_: Resources.NotFoundException) { "" }

    private fun label(id: String): String = with(activity.packageManager) { try { getApplicationLabel(getApplicationInfo(id, 0)).toString() } catch (_: Exception) { "" } }

    private fun answer(n: Notification): Pair<PendingIntent, RemoteInput>? = n.actions.orEmpty().firstNotNullOfOrNull { a ->
        a.remoteInputs?.firstOrNull { it.allowFreeFormInput }?.let { a.actionIntent to it }
    }
}

/** Android starts it once you allow it, and only then. It keeps nothing: it is asked for what is waiting now. */
class NoticeService : NotificationListenerService() {
    override fun onListenerConnected() { on = this }
    override fun onListenerDisconnected() { on = null }
    override fun onDestroy() { on = null; super.onDestroy() }

    fun waiting(): List<StatusBarNotification> = try { activeNotifications.orEmpty().toList() } catch (_: SecurityException) { emptyList() }

    companion object {
        @Volatile var on: NoticeService? = null
    }
}

object NoticeRules {
    private val QUIET = setOf(
        Notification.CATEGORY_TRANSPORT, Notification.CATEGORY_PROGRESS, Notification.CATEGORY_SERVICE, Notification.CATEGORY_SYSTEM, Notification.CATEGORY_CALL,
    )

    /** Not music, downloads or an app that is running, and not a group's summary: its messages are there one by one. */
    fun worthReading(flags: Int, category: String?): Boolean =
        flags and (Notification.FLAG_ONGOING_EVENT or Notification.FLAG_FOREGROUND_SERVICE or Notification.FLAG_GROUP_SUMMARY) == 0 && category !in QUIET

    /**
     * Android 15 hides messages it finds sensitive: every other app gets [placeholder] instead of the words.
     * In a chat it also sends one message from a person without a name, which says it in any language.
     */
    fun isHidden(text: String, placeholder: String, senders: List<CharSequence?>): Boolean =
        (placeholder.isNotBlank() && text.trim() == placeholder.trim()) || (senders.size == 1 && senders[0]?.isEmpty() == true)

    /** A login code or card number: others in the room shouldn't hear it. */
    fun hasCode(text: String): Boolean = PilotRules.redact(text) != text
}
