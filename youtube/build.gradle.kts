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
        versionCode = 1
        versionName = "1.0"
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
