# ML Kit (the QR reader) finds its parts by the names in the manifest and makes each with its
# no-argument constructor, by reflection. R8 kept the classes but dropped those constructors, so
# nothing registered and BarcodeScanning.getClient() crashed the store build (the debug one was fine).
-keep class * implements com.google.firebase.components.ComponentRegistrar { <init>(); }
