plugins {
    id("com.google.gms.google-services") version "4.6.0" apply false
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

// The optional Firebase file targets the real package. Probe has its own id and stays local.
if (file("google-services.json").exists()) {
    apply(plugin = "com.google.gms.google-services")
    tasks.matching { it.name == "processProbeGoogleServices" }.configureEach { enabled = false }
}

android {
    namespace = "sh.tucano.android"
    compileSdk = 37

    defaultConfig {
        applicationId = "sh.tucano.android"
        minSdk = 26
        targetSdk = 36
        versionCode = 5
        versionName = "1.3.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    // The Play upload key lives outside the repository (TUCANO_UPLOAD_STORE: the .jks; TUCANO_UPLOAD_PASS:
    // its password, from the Keychain). Without them the release build comes out unsigned, as before.
    val uploadStore = System.getenv("TUCANO_UPLOAD_STORE")
    val uploadPass = System.getenv("TUCANO_UPLOAD_PASS")
    signingConfigs {
        if (uploadStore != null && uploadPass != null) create("upload") {
            storeFile = file(uploadStore)
            storePassword = uploadPass
            keyAlias = "upload"
            keyPassword = uploadPass
        }
    }

    buildTypes {
        // The release build, shrunk the same way, under another id: it installs beside the debug one,
        // to see on an emulator what only the store's build does.
        create("probe") {
            initWith(getByName("debug"))
            applicationIdSuffix = ".probe"
            isDebuggable = false
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            matchingFallbacks += "release"
        }
        release {
            signingConfigs.findByName("upload")?.let { signingConfig = it }
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures {
        compose = true
        buildConfig = true
    }
    androidResources {
        // Português e inglês, como no iPhone: o idioma do app segue o do aparelho (ou o escolhido nos Ajustes).
        localeFilters += listOf("en", "pt")
    }
}

kotlin { jvmToolchain(17) }

dependencies {
    implementation(project(":core"))
    implementation("com.google.firebase:firebase-messaging:26.0.3")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-play-services:1.11.0")
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.foundation)
    implementation(libs.compose.material3)
    implementation(libs.compose.material.icons)
    implementation(libs.compose.ui.tooling.preview)
    implementation(libs.activity.compose)
    implementation(libs.lifecycle.runtime.compose)
    implementation(libs.lifecycle.process)
    implementation(libs.coroutines.android)
    implementation(libs.camera.camera2)
    implementation(libs.camera.lifecycle)
    implementation(libs.camera.view)
    implementation(libs.mlkit.barcode)
    implementation(libs.coil.compose)
    implementation("com.google.zxing:core:3.5.3") // the invite's QR code (People.kt)
    // Custom Tabs: a sign-in page inside the app, as the iPhone's Safari sheet (connectors, logins).
    implementation("androidx.browser:browser:1.8.0")
    debugImplementation(libs.compose.ui.tooling)
    debugImplementation(libs.compose.ui.test.manifest)
    androidTestImplementation(platform(libs.compose.bom))
    androidTestImplementation(libs.compose.ui.test.junit4)
    androidTestImplementation(libs.androidx.test.runner)
    androidTestImplementation(libs.androidx.test.ext.junit)
}
