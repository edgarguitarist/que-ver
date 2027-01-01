package com.edgarguitarist.quever

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.view.WindowInsets
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import android.window.OnBackInvokedDispatcher
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors

private const val ORIGEN = "que-ver.local"   // no existe en la red: lo responde la app con sus propios archivos

class MainActivity : Activity() {
    private lateinit var web: WebView
    private val hilos = Executors.newFixedThreadPool(3)

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(estado: Bundle?) {
        super.onCreate(estado)
        web = WebView(this)
        web.setBackgroundColor(getColor(R.color.fondo))
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.webChromeClient = WebChromeClient()
        web.webViewClient = object : WebViewClient() {
            // Solo se navega dentro de la app: el puente nativo nunca queda al alcance de otra página.
            // Los enlaces de «Dónde verlo» se abren fuera: en la app de Netflix, Crunchyroll… o en el navegador.
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                if (r.url.host == ORIGEN) return false
                if (r.hasGesture() && r.url.scheme in setOf("https", "http")) try {
                    startActivity(Intent(Intent.ACTION_VIEW, r.url))
                } catch (e: ActivityNotFoundException) {
                    Toast.makeText(this@MainActivity, "No hay con qué abrir ese enlace", Toast.LENGTH_SHORT).show()
                }
                return true
            }
            override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? {
                if (r.url.host != ORIGEN) return null
                val archivo = r.url.path!!.trimStart('/').ifEmpty { "index.html" }
                val tipo = when (archivo.substringAfterLast('.')) {
                    "html" -> "text/html"; "js" -> "text/javascript"; "css" -> "text/css"; "svg" -> "image/svg+xml"; "woff2" -> "font/woff2"; else -> "application/octet-stream"
                }
                return try {
                    WebResourceResponse(tipo, "utf-8", assets.open(archivo))
                } catch (e: java.io.IOException) {
                    WebResourceResponse("text/plain", "utf-8", 404, "No existe", null, null)
                }
            }
        }
        web.addJavascriptInterface(Puente(), "Nativo")
        val marco = FrameLayout(this)
        marco.addView(web)
        // Las barras del sistema y el teclado empujan la página en vez de taparla.
        marco.setOnApplyWindowInsetsListener { v, i ->
            if (Build.VERSION.SDK_INT >= 30) {
                val m = i.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.ime() or WindowInsets.Type.displayCutout())
                v.setPadding(m.left, m.top, m.right, m.bottom)
                WindowInsets.CONSUMED
            } else {
                @Suppress("DEPRECATION") v.setPadding(i.systemWindowInsetLeft, i.systemWindowInsetTop, i.systemWindowInsetRight, i.systemWindowInsetBottom)
                @Suppress("DEPRECATION") i.consumeSystemWindowInsets()
            }
        }
        setContentView(marco)
        if (Build.VERSION.SDK_INT >= 33) onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) { atras() }
        programarAvisos(applicationContext)
        if (estado == null && Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        if (estado == null) hilos.execute { Actualizador.buscar(this) }
        if (estado == null || web.restoreState(estado) == null) web.loadUrl("https://$ORIGEN/index.html")
    }

    private fun atras() { if (web.canGoBack()) web.goBack() else finish() }

    @Deprecated("Hasta Android 12") @Suppress("DEPRECATION")
    override fun onBackPressed() = atras()

    override fun onSaveInstanceState(b: Bundle) { super.onSaveInstanceState(b); web.saveState(b) }
    override fun onDestroy() { hilos.shutdown(); web.destroy(); super.onDestroy() }

    inner class Puente {
        @JavascriptInterface
        fun pedir(id: String, metodo: String, ruta: String, cuerpo: String) {
            if (!ruta.startsWith("/api/")) return
            hilos.execute {
                val (codigo, texto) = pedir(this@MainActivity, metodo, ruta, cuerpo, buscar = true)
                responder(id, codigo, texto)
            }
        }

        /** Todas las PC con Qué ver que hay en el wifi, para elegir a mano. */
        @JavascriptInterface
        fun buscar(id: String) = hilos.execute {
            val l = Buscar.todas(this@MainActivity).map { JSONObject().put("url", it.url).put("id", it.id).put("nombre", it.nombre) }
            responder(id, 200, JSONArray(l).toString())
        }

        private fun responder(id: String, codigo: Int, texto: String) =
            runOnUiThread { web.evaluateJavascript("alResponder(${JSONObject.quote(id)},$codigo,${JSONObject.quote(texto)})", null) }

        @JavascriptInterface
        fun guardarCola(json: String) {
            ajustes(this@MainActivity).edit().putString("cola", json).apply()
            if (json != "[]") programarEnvio(applicationContext)
        }

        /** Primero comprueba que en esa dirección siga estando tu PC (o la encuentra de nuevo). */
        @JavascriptInterface
        fun ver(video: String) = hilos.execute {
            if (!video.matches(Regex("[0-9a-f]{12}"))) return@execute
            val hay = pedir(this@MainActivity, "GET", "/api/hola", "", buscar = true).first == 200
            runOnUiThread {
                if (hay) startActivity(Intent(this@MainActivity, Cine::class.java).putExtra("video", video))
                else Toast.makeText(this@MainActivity, "Sin conexión con tu PC", Toast.LENGTH_SHORT).show()
            }
        }

        @JavascriptInterface fun servidor() = servidor(this@MainActivity) ?: ""

        @JavascriptInterface
        fun ponerServidor(s: String, id: String) {
            val limpio = s.trim().trimEnd('/').let { if (it.startsWith("http")) it else "http://$it" }
            Buscar.elegir(this@MainActivity, limpio, id.ifEmpty { null })
        }
    }
}
