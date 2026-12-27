package com.edgarguitarist.quever

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.SystemClock
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.URL
import java.util.concurrent.Callable
import java.util.concurrent.Executors

class Pc(val url: String, val id: String, val nombre: String)

/** Encuentra en el wifi la PC que tiene Qué ver, sin que nadie escriba su dirección. */
object Buscar {
    private const val PUERTO = 4330
    private var redAnterior = ""
    private var ultima = 0L

    /**
     * Se llama cuando `fallida` no respondió. Verdadero si ya hay otra dirección que probar.
     * Solo acepta la PC de siempre: en casa de otra persona que también use Qué ver, no se conecta a su lista.
     */
    @Synchronized
    fun reencontrar(ctx: Context, fallida: String?): Boolean {
        if (servidor(ctx) != fallida) return true // otro hilo la encontró mientras este esperaba
        val red = misDirecciones(ctx).joinToString()
        if (red.isEmpty()) return false
        // La pantalla reintenta cada 30 s: en una misma red basta con recorrerla cada 5 minutos.
        if (red == redAnterior && SystemClock.elapsedRealtime() - ultima < 5 * 60_000L) return false
        val pcs = todas(ctx)
        redAnterior = red
        ultima = SystemClock.elapsedRealtime()
        val mia = ajustes(ctx).getString("servidor_id", null)
        val pc = (if (mia != null) pcs.find { it.id == mia } else pcs.singleOrNull()) ?: return false
        elegir(ctx, pc.url, pc.id)
        return true
    }

    fun elegir(ctx: Context, url: String, id: String?) =
        ajustes(ctx).edit().putString("servidor", url).putString("servidor_id", id).apply()

    /** shortcut: solo mira las 254 direcciones vecinas y el puerto 4330; en otra red o puerto se escribe a mano. */
    fun todas(ctx: Context): List<Pc> {
        val mias = misDirecciones(ctx)
        val vecinas = mias.map { it.substringBeforeLast('.') }.distinct().flatMap { r -> (1..254).map { "$r.$it" } } - mias.toSet()
        if (vecinas.isEmpty()) return emptyList()
        val hilos = Executors.newFixedThreadPool(128)
        try {
            return hilos.invokeAll(vecinas.map { ip -> Callable { saludar("http://$ip:$PUERTO") } }).mapNotNull { it.get() }.distinctBy { it.id }
        } finally {
            hilos.shutdown()
        }
    }

    private fun saludar(url: String): Pc? = try {
        val c = URL("$url/api/hola").openConnection() as HttpURLConnection
        c.connectTimeout = 1000
        c.readTimeout = 2000
        c.instanceFollowRedirects = false
        val id = c.getHeaderField(CABECERA)
        if (c.responseCode != 200 || id.isNullOrEmpty()) { c.disconnect(); null }
        else {
            val b = CharArray(1000)
            val n = c.inputStream.bufferedReader().use { it.read(b) }
            Pc(url, id, JSONObject(String(b, 0, maxOf(n, 0))).optString("nombre"))
        }
    } catch (e: Exception) {
        null
    }

    /** Solo wifi o cable: con datos móviles las direcciones vecinas son de desconocidos. */
    @Suppress("DEPRECATION")
    private fun misDirecciones(ctx: Context): List<String> {
        val cm = ctx.getSystemService(ConnectivityManager::class.java)
        return cm.allNetworks.filter { r ->
            val c = cm.getNetworkCapabilities(r)
            c != null && c.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN) &&
                (c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || c.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))
        }.flatMap { r -> cm.getLinkProperties(r)?.linkAddresses.orEmpty().map { it.address } }
            .filter { it is Inet4Address && it.isSiteLocalAddress }.mapNotNull { it.hostAddress }
    }
}
