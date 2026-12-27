package com.edgarguitarist.quever

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit

fun ajustes(ctx: Context) = ctx.getSharedPreferences("quever", Context.MODE_PRIVATE)
fun servidor(ctx: Context) = ajustes(ctx).getString("servidor", null) ?: BuildConfig.SERVIDOR

/** Código HTTP y cuerpo; código 0 si no se pudo llegar a la PC. */
fun pedir(ctx: Context, metodo: String, ruta: String, cuerpo: String): Pair<Int, String> = try {
    val c = URL(servidor(ctx) + ruta).openConnection() as HttpURLConnection
    c.requestMethod = metodo
    c.connectTimeout = 4000
    c.readTimeout = 40000
    if (metodo == "POST") {
        c.doOutput = true
        c.setRequestProperty("content-type", "application/json")
        c.outputStream.use { it.write(cuerpo.toByteArray()) }
    }
    val codigo = c.responseCode
    codigo to ((if (codigo < 400) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: "")
} catch (e: Exception) {
    0 to ""
}

/**
 * Manda lo anotado sin conexión cuando el teléfono vuelve a un wifi, aunque la app esté cerrada.
 * Si ese wifi no es el de casa, Android lo reintenta más tarde. Repetir no duplica: cada cambio lleva su id.
 */
class Enviar(ctx: Context, p: WorkerParameters) : Worker(ctx, p) {
    override fun doWork(): Result {
        val a = ajustes(applicationContext)
        val cola = a.getString("cola", "[]")!!
        if (cola == "[]") return Result.success()
        if (pedir(applicationContext, "POST", "/api/sync", "{\"cambios\":$cola}").first != 200) return Result.retry()
        // Si mientras tanto se anotó algo más, esa cola nueva ya programó su propio envío.
        if (a.getString("cola", "[]") == cola) a.edit().putString("cola", "[]").apply()
        return Result.success()
    }
}

fun programarEnvio(ctx: Context) {
    val t = OneTimeWorkRequestBuilder<Enviar>()
        .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.UNMETERED).build())
        .setBackoffCriteria(BackoffPolicy.LINEAR, 10, TimeUnit.MINUTES)
        .build()
    WorkManager.getInstance(ctx).enqueueUniqueWork("enviar", ExistingWorkPolicy.REPLACE, t)
}
