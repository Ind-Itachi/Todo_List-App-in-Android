plugins {
    alias(libs.plugins.android.application)
}

android {
    namespace = "com.example.ytbackground"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.example.ytbackground"
        minSdk = 24
        targetSdk = 35
        // Every GitHub build gets a higher version number, so it installs as an update.
        val build = System.getenv("GITHUB_RUN_NUMBER")?.toIntOrNull() ?: 1
        versionCode = build
        versionName = "1.$build"
    }

    signingConfigs {
        getByName("debug") {
            // GitHub builds sign with one key kept between builds (see the workflow), so a
            // new APK installs over the old app as an update instead of needing an uninstall.
            System.getenv("SATSANG_KEYSTORE")?.let { storeFile = file(it) }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }
}

dependencies {
    implementation(libs.appcompat)
    implementation(libs.activity)
    implementation(libs.core)
    implementation(libs.webkit)
    implementation(libs.media)
    implementation(libs.swiperefreshlayout)
}
