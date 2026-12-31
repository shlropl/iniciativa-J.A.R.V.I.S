package com.ultron.phone

import android.Manifest
import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder

/**
 * Keeps a running conversation alive while another app is in front. Android then allows the microphone, and shows this
 * notice the whole time. It is only started while Jarvis is on the screen, and never starts by itself.
 */
class BackgroundService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == STOP) {
            onStop?.invoke()
            stopSelf()
            return START_NOT_STICKY
        }
        val notice = notice()
        if (Build.VERSION.SDK_INT >= 30) startForeground(ID, notice, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE) else startForeground(ID, notice)
        running = true
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        running = false
        super.onDestroy()
    }

    private fun notice(): Notification {
        val b = if (Build.VERSION.SDK_INT >= 26) {
            getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel(CHANNEL, "Jarvis em segundo plano", NotificationManager.IMPORTANCE_LOW))
            Notification.Builder(this, CHANNEL)
        } else @Suppress("DEPRECATION") Notification.Builder(this)
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val stop = PendingIntent.getService(this, 1, Intent(this, BackgroundService::class.java).setAction(STOP), PendingIntent.FLAG_IMMUTABLE)
        @Suppress("DEPRECATION")
        return b.setSmallIcon(android.R.drawable.ic_btn_speak_now).setContentTitle("Jarvis está ouvindo").setContentText("Diga “Jarvis” e o seu pedido.")
            .setContentIntent(open).setOngoing(true).addAction(Notification.Action.Builder(0, "Parar", stop).build()).build()
    }

    companion object {
        private const val STOP = "parar"
        private const val CHANNEL = "segundo-plano"
        private const val ID = 7
        @Volatile var running = false
            private set
        var onStop: (() -> Unit)? = null // MainActivity tells the page

        /** Without the microphone permission there is nothing to keep alive. */
        fun set(activity: Activity, on: Boolean) {
            val service = Intent(activity, BackgroundService::class.java)
            if (!on) activity.stopService(service)
            else if (!running && activity.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                if (Build.VERSION.SDK_INT >= 26) activity.startForegroundService(service) else activity.startService(service)
            }
        }
    }
}
