// What the app decides without a screen: the line to a Tucano (events and calls), the models,
// pairing, where a server's page may go, Markdown in blocks. Plain Kotlin, tested on the Mac
// with `./gradlew :core:test`, no emulator needed (the iOS Core/ in Kotlin).
plugins {
    alias(libs.plugins.kotlin.jvm)
    alias(libs.plugins.kotlin.serialization)
}

kotlin { jvmToolchain(17) }

dependencies {
    api(libs.coroutines.core)
    api(libs.serialization.json)
    api(libs.okhttp)
    testImplementation(libs.junit)
    testImplementation(libs.coroutines.test)
    testImplementation(libs.okhttp.mockwebserver)
}

tasks.test {
    // Live tests against a real server, as on iOS: TUCANO_TEST_LINK=<pairing link> ./gradlew :core:test
    // (and TUCANO_TEST_MORE, _MANAGE, _SEND, _INVITE for the rest). The test process inherits the
    // environment; the link is never written into the build's configuration or its cache, and a
    // run with any of them set always runs.
    val live = listOf("TUCANO_TEST_LINK", "TUCANO_TEST_MORE", "TUCANO_TEST_MANAGE", "TUCANO_TEST_SEND", "TUCANO_TEST_INVITE")
    outputs.upToDateWhen { live.all { System.getenv(it).isNullOrEmpty() } }
    outputs.cacheIf { live.all { System.getenv(it).isNullOrEmpty() } }
    testLogging {
        events("passed", "skipped", "failed")
        exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
    }
    // Read when the tests run, never while configuring (the configuration cache would keep it).
    doFirst { testLogging.showStandardStreams = live.any { !System.getenv(it).isNullOrEmpty() } }
}
