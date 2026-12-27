package com.edgarguitarist.quever

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONArray
import java.util.concurrent.TimeUnit

/** Pregunta a la PC qué salió de lo que ya terminaste y avisa una sola vez por capítulo o temporada. */
class Avisar(ctx: Context, p: WorkerParameters) : Worker(ctx, p) {
    override fun doWork(): Result {
        val ctx = applicationContext
        val (codigo, texto) = pedir(ctx, "GET", "/api/novedades", "")
        if (codigo != 200) return Result.success() // fuera de casa: se vuelve a mirar en la próxima vuelta
        val lista = JSONArray(texto)
        val todas = (0 until lista.length()).map { lista.getJSONObject(it) }
        val avisadas = ajustes(ctx).getStringSet("avisadas", emptySet())!!
        val nm = ctx.getSystemService(NotificationManager::class.java)
        // Sin permiso no se dan por avisadas: si lo concedes después, llegan.
        if (!nm.areNotificationsEnabled()) return Result.success()
        nm.createNotificationChannel(NotificationChannel("nuevos", "Capítulos y temporadas nuevas", NotificationManager.IMPORTANCE_DEFAULT))
        for (n in todas.filter { it.getString("clave") !in avisadas }) {
            val abrir = PendingIntent.getActivity(ctx, 0, Intent(ctx, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
            nm.notify(n.getString("clave").substringBefore(':').hashCode(), NotificationCompat.Builder(ctx, "nuevos")
                .setSmallIcon(R.drawable.aviso).setColor(0xFFFF5B45.toInt())
                .setContentTitle(n.getString("titulo")).setContentText(n.getString("texto"))
                .setContentIntent(abrir).setAutoCancel(true).build())
        }
        ajustes(ctx).edit().putStringSet("avisadas", todas.map { it.getString("clave") }.toSet()).apply()
        return Result.success()
    }
}

fun programarAvisos(ctx: Context) {
    val t = PeriodicWorkRequestBuilder<Avisar>(3, TimeUnit.HOURS)
        .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.UNMETERED).build()).build()
    WorkManager.getInstance(ctx).enqueueUniquePeriodicWork("avisos", ExistingPeriodicWorkPolicy.KEEP, t)
}
