package com.edgarguitarist.quever

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.ActivityInfo
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import android.window.OnBackInvokedDispatcher

/**
 * El reproductor, servido por tu PC. Va en su propia pantalla porque la página de la app es «segura» y el navegador no deja
 * que una así cargue un video sin cifrar. Aquí no hay puente nativo: es una página de la red.
 */
class Cine : Activity() {
    private lateinit var web: WebView
    private var completa: View? = null
    private var alSalir: WebChromeClient.CustomViewCallback? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(estado: Bundle?) {
        super.onCreate(estado)
        val pc = servidor(this) ?: return finish()
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        web = WebView(this)
        web.setBackgroundColor(Color.BLACK)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.settings.mediaPlaybackRequiresUserGesture = false
        web.webViewClient = object : WebViewClient() {
            // Solo sale de aquí el propio video, hacia otro reproductor.
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                if (r.hasGesture() && r.url.toString().startsWith("$pc/api/video?")) try {
                    startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(r.url, "video/*"))
                } catch (e: ActivityNotFoundException) {
                    Toast.makeText(this@Cine, "Instala un reproductor como VLC", Toast.LENGTH_LONG).show()
                }
                return true
            }
            // Al cerrar el video la página vuelve a su inicio: ahí termina esta pantalla.
            override fun doUpdateVisitedHistory(v: WebView, url: String, otraVez: Boolean) { if ("/play:" !in url && "/votar:" !in url) finish() }
            override fun onReceivedError(v: WebView, r: WebResourceRequest, e: WebResourceError) {
                if (!r.isForMainFrame) return
                Toast.makeText(this@Cine, "Sin conexión con tu PC", Toast.LENGTH_SHORT).show()
                finish()
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowCustomView(v: View, c: CustomViewCallback) {
                if (completa != null) return c.onCustomViewHidden()
                completa = v; alSalir = c
                v.setBackgroundColor(Color.BLACK)
                (window.decorView as ViewGroup).addView(v, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
                requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                barras(false)
            }
            override fun onHideCustomView() {
                (window.decorView as ViewGroup).removeView(completa ?: return)
                completa = null
                alSalir?.onCustomViewHidden(); alSalir = null
                requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                barras(true)
            }
        }
        val marco = FrameLayout(this)
        marco.addView(web)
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
        web.loadUrl("$pc/#hoy/play:${intent.getStringExtra("video")}")
    }

    private fun atras() { if (completa != null) web.evaluateJavascript("document.exitFullscreen()", null) else finish() }

    @Deprecated("Hasta Android 12") @Suppress("DEPRECATION")
    override fun onBackPressed() = atras()

    private fun barras(ver: Boolean) {
        if (Build.VERSION.SDK_INT >= 30) window.insetsController?.run {
            systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            if (ver) show(WindowInsets.Type.systemBars()) else hide(WindowInsets.Type.systemBars())
        } else @Suppress("DEPRECATION") {
            window.decorView.systemUiVisibility = if (ver) 0 else View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
        }
    }

    // Al salir o apagar la pantalla el video se detiene.
    override fun onPause() { super.onPause(); if (::web.isInitialized) web.onPause() }
    override fun onResume() { super.onResume(); if (::web.isInitialized) web.onResume() }
    override fun onDestroy() { if (::web.isInitialized) web.destroy(); super.onDestroy() }
}
