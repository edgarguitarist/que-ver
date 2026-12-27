import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.edgarguitarist.quever"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.edgarguitarist.quever"
        minSdk = 28
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
        // Dirección inicial de la PC: sale de local.properties (servidor=http://…), que no se versiona. Se cambia desde la app.
        val local = Properties().apply { rootProject.file("local.properties").takeIf { it.exists() }?.reader()?.use { load(it) } }
        buildConfigField("String", "SERVIDOR", "\"${local.getProperty("servidor", "http://192.168.1.10:4330")}\"")
    }

    // La interfaz es la misma de la web: se empaqueta tal cual, sin copia que mantener.
    sourceSets["main"].assets.srcDirs("../../public")

    // La misma llave de release que Clima y Lince.
    fun clave(nombre: String): String? =
        (project.findProperty("CLIMA_$nombre") ?: project.findProperty("LINCE_$nombre")) as String?
            ?: System.getenv("CLIMA_$nombre") ?: System.getenv("LINCE_$nombre")
    val almacen = clave("STORE_FILE")?.takeIf { file(it).exists() }
    signingConfigs {
        if (almacen != null) create("release") {
            storeFile = file(almacen)
            storePassword = clave("STORE_PASSWORD")
            keyAlias = clave("KEY_ALIAS")
            keyPassword = clave("KEY_PASSWORD")
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            // Sin la llave falla: firmada con otra, el teléfono no dejaría actualizar.
            signingConfig = signingConfigs.findByName("release")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures { buildConfig = true }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.work:work-runtime-ktx:2.10.0")
    implementation("androidx.core:core-ktx:1.15.0")
}
