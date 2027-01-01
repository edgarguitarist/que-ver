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
fun servidor(ctx: Context): String? = ajustes(ctx).getString("servidor", null)

/** Cada servidor dice quién es en esta cabecera; si no coincide con el tuyo, no se le manda ni se le cree nada. */
const val CABECERA = "x-que-ver"

/**
 * Código HTTP y cuerpo; código 0 si no se pudo llegar a la PC. Con `buscar`, si no responde donde siempre
 * la busca en el wifi (el router pudo cambiarle la dirección) y repite el pedido.
 */
fun pedir(ctx: Context, metodo: String, ruta: String, cuerpo: String, buscar: Boolean = false): Pair<Int, String> {
    val s = servidor(ctx)
    val r = s?.let { enviar(ctx, it, metodo, ruta, cuerpo) }
    if (r != null || !buscar || !Buscar.reencontrar(ctx, s)) return r ?: (0 to "")
    return servidor(ctx)?.let { enviar(ctx, it, metodo, ruta, cuerpo) } ?: (0 to "")
}

private fun enviar(ctx: Context, servidor: String, metodo: String, ruta: String, cuerpo: String): Pair<Int, String>? = try {
    val mio = ajustes(ctx).getString("servidor_id", null)
    val c = URL(servidor + ruta).openConnection() as HttpURLConnection
    c.requestMethod = metodo
    c.connectTimeout = 4000
    c.readTimeout = 40000
    if (mio != null) c.setRequestProperty(CABECERA, mio)
    if (metodo == "POST") {
        c.doOutput = true
        c.setRequestProperty("content-type", "application/json")
        c.outputStream.use { it.write(cuerpo.toByteArray()) }
    }
    val codigo = c.responseCode
    val texto = (if (codigo < 400) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
    val suyo = c.getHeaderField(CABECERA)
    // Dirección escrita a mano: se recuerda quién respondió la primera vez.
    if (suyo != null && mio == null) Buscar.elegir(ctx, servidor, suyo)
    if (suyo == null || (mio != null && suyo != mio)) null else codigo to texto
} catch (e: Exception) {
    null
}

/**
 * Manda lo anotado sin conexión cuando el teléfono vuelve a un wifi, aunque la app esté cerrada.
 * No busca la PC: recorrer cada wifi ajeno desde el segundo plano no corresponde. Si ese wifi no es el de casa, Android lo reintenta más tarde. Repetir no duplica: cada cambio lleva su id.
 */
class Enviar(ctx: Context, p: WorkerParameters) : Worker(ctx, p) {
    override fun doWork(): Result {
        val a = ajustes(applicationContext)
        val cola = a.getString("cola", "[]")!!
        if (cola == "[]") return Result.success()
        if (pedir(applicationContext, "POST", "/api/sync", "{\"cambios\":$cola,\"ahora\":${System.currentTimeMillis()}}").first != 200) return Result.retry()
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
