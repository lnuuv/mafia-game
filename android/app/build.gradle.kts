import java.net.URI
import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
}

/** The web origin the app hosts (see gradle.properties). */
val mafiaOrigin: String = (findProperty("mafia.origin") as String? ?: "https://mafia-game-bay.vercel.app").trimEnd('/')
val originUri: URI = URI(mafiaOrigin)
require(originUri.scheme == "https" || originUri.host in setOf("localhost", "127.0.0.1", "10.0.2.2")) {
    "mafia.origin must be https (plain http is allowed only for local development hosts): $mafiaOrigin"
}
require(originUri.path.isNullOrEmpty() && originUri.query == null) { "mafia.origin must be an origin without a path: $mafiaOrigin" }

/** Host whose https links (invitations, room links) open the app. Always the public site. */
val linkHost: String = (findProperty("mafia.linkHost") as String?) ?: "mafia-game-bay.vercel.app"

/**
 * Release signing is read from android/keystore.properties (git-ignored) or from
 * environment variables, so no key or password is ever committed. Without them,
 * `assembleRelease` produces an unsigned APK. See docs/ANDROID.md.
 */
val keystoreProps = Properties().apply {
    val file = rootProject.file("keystore.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}
fun signingValue(key: String, env: String): String? = keystoreProps.getProperty(key) ?: System.getenv(env)
val releaseStoreFile = signingValue("storeFile", "MAFIA_KEYSTORE_FILE")

android {
    namespace = "com.lnuuv.mafia"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.lnuuv.mafia"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "1.0.0"

        buildConfigField("String", "MAFIA_ORIGIN", "\"$mafiaOrigin\"")
        buildConfigField("String", "MAFIA_LINK_HOST", "\"$linkHost\"")
        manifestPlaceholders["mafiaLinkHost"] = linkHost
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    signingConfigs {
        if (releaseStoreFile != null) {
            create("release") {
                storeFile = file(releaseStoreFile)
                storePassword = signingValue("storePassword", "MAFIA_KEYSTORE_PASSWORD")
                keyAlias = signingValue("keyAlias", "MAFIA_KEY_ALIAS")
                keyPassword = signingValue("keyPassword", "MAFIA_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        debug {
            // Installs next to a release build instead of conflicting with it.
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.findByName("release")
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    packaging {
        resources.excludes += setOf("META-INF/{AL2.0,LGPL2.1}", "META-INF/*.kotlin_module", "DebugProbesKt.bin")
    }

    lint {
        abortOnError = true
        warningsAsErrors = false
        disable += setOf("GradleDependency", "NewerVersionAvailable", "AndroidGradlePluginVersion", "OldTargetApi")
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }

    // The app follows the game's language cookie at runtime (Arabic or English), whatever
    // the device language, so an App Bundle must not split the strings by language.
    bundle {
        language {
            enableSplit = false
        }
    }
}

kotlin {
    // Built with whichever JDK runs Gradle (17+, e.g. Android Studio's bundled JDK 21), emitting Java 17 bytecode.
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity)
    implementation(libs.androidx.webkit)
    implementation(libs.androidx.splashscreen)
    implementation(libs.androidx.camera.core)
    implementation(libs.androidx.camera.camera2)
    implementation(libs.androidx.camera.lifecycle)
    implementation(libs.androidx.camera.view)
    implementation(libs.zxing.core)

    testImplementation(libs.junit)
    // The real org.json, so JVM unit tests can exercise the bridge protocol.
    testImplementation(libs.org.json)
}
