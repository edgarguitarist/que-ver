package com.edgarguitarist.quever

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.widget.Toast
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/** Avisa de la versión nueva publicada en GitHub y la instala (el mismo esquema que Clima, sin Compose). */
object Actualizador {
    private const val API = "https://api.github.com/repos/edgarguitarist/que-ver/releases/latest"

    /** Se llama fuera del hilo principal. Sin red, o sin versión nueva, no dice nada. */
    fun buscar(a: Activity) {
        try {
            val j = JSONObject(abrir(API).inputStream.bufferedReader().use { it.readText() })
            val version = j.getString("tag_name").removePrefix("v")
            val p = ajustes(a)
            if (comparar(version, BuildConfig.VERSION_NAME) <= 0) return
            // «Ahora no» vale por un día.
            if (p.getString("omitida", null) == version && System.currentTimeMillis() - p.getLong("omitida_en", 0) < 24 * 3600_000L) return
            val apks = j.getJSONArray("assets")
            val url = (0 until apks.length()).map { apks.getJSONObject(it).getString("browser_download_url") }.firstOrNull { it.endsWith(".apk") } ?: return
            val notas = j.optString("body").replace("**", "").replace("`", "").trim()
            a.runOnUiThread { if (!a.isFinishing && !a.isDestroyed) preguntar(a, version, notas, url) }
        } catch (e: Exception) {
            android.util.Log.w("QueVer", "No se pudo consultar la versión nueva", e)
        }
    }

    private fun preguntar(a: Activity, version: String, notas: String, url: String) {
        AlertDialog.Builder(a).setTitle("Qué ver $version disponible").setMessage(notas)
            .setPositiveButton("Actualizar") { _, _ ->
                avisar(a, "Bajando la actualización…")
                thread {
                    try {
                        val f = File(File(a.cacheDir, "actualizacion").apply { deleteRecursively(); mkdirs() }, "QueVer-$version.apk")
                        val c = abrir(url)
                        c.inputStream.use { i -> f.outputStream().use { i.copyTo(it) } }
                        if (c.contentLengthLong > 0 && f.length() != c.contentLengthLong) error("la descarga quedó incompleta")
                        if (!mismaFirma(a, f)) error("está firmada con otra llave")
                        val uri = FileProvider.getUriForFile(a, "${a.packageName}.archivos", f)
                        a.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
                    } catch (e: Exception) {
                        avisar(a, "No se pudo actualizar: ${e.message}")
                    }
                }
            }
            .setNegativeButton("Ahora no") { _, _ -> ajustes(a).edit().putString("omitida", version).putLong("omitida_en", System.currentTimeMillis()).apply() }
            .show()
    }

    private fun avisar(a: Activity, t: String) = a.runOnUiThread { Toast.makeText(a, t, Toast.LENGTH_LONG).show() }

    private fun mismaFirma(ctx: Context, f: File): Boolean {
        val pm = ctx.packageManager
        fun firmas(i: PackageInfo?) = i?.signingInfo?.apkContentsSigners?.map { it.toCharsString() }?.toSet()
        return firmas(pm.getPackageArchiveInfo(f.path, PackageManager.GET_SIGNING_CERTIFICATES)) == firmas(pm.getPackageInfo(ctx.packageName, PackageManager.GET_SIGNING_CERTIFICATES))
    }

    /** 0.1.10 > 0.1.9: compara número a número, no como texto. */
    internal fun comparar(a: String, b: String): Int {
        val x = a.split('.').map { it.toIntOrNull() ?: 0 }
        val y = b.split('.').map { it.toIntOrNull() ?: 0 }
        return (0 until maxOf(x.size, y.size)).map { x.getOrElse(it) { 0 } - y.getOrElse(it) { 0 } }.firstOrNull { it != 0 } ?: 0
    }

    private fun abrir(url: String) = (URL(url).openConnection() as HttpURLConnection).apply {
        setRequestProperty("User-Agent", "QueVer") // GitHub rechaza pedidos sin User-Agent
        connectTimeout = 15_000
        readTimeout = 30_000
        if (responseCode != 200) error("GitHub respondió $responseCode")
    }
}
