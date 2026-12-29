# Preserve clean stack traces in R8 release builds
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod

# Kotlin Serialization (compile-time & runtime serializers)
-keepattributes RuntimeVisibleAnnotations,AnnotationDefault
-keepclassmembers class * {
    @kotlinx.serialization.Serializable <fields>;
}
-keep,includedescriptorclasses class com.foroscreation.ai.**$$serializer { *; }
-keepclassmembers class com.foroscreation.ai.** {
    *** Companion;
}
-keepclasseswithmembers class com.foroscreation.ai.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-dontwarn kotlinx.serialization.**

# Kotlin Coroutines
-keepnames class kotlinx.coroutines.internal.MainDispatcherFactory {}
-keepnames class kotlinx.coroutines.CoroutineExceptionHandler {}
-dontwarn kotlinx.coroutines.**

# Room & AndroidX WorkManager / Startup
-keep class * extends androidx.room.RoomDatabase
-keep class androidx.room.paging.** { *; }
-keep class com.foroscreation.ai.ForosApp { *; }
-keep class com.foroscreation.ai.models.ModelDownloadWorker { *; }

# OkHttp 4 & Okio
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn javax.annotation.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**

# MediaPipe Tasks GenAI & Vision
-keep class com.google.mediapipe.** { *; }
-dontwarn com.google.mediapipe.**
-dontwarn com.google.protobuf.**

# LiteRT / TensorFlow Lite
-keep class com.google.ai.edge.litert.** { *; }
-keep class org.tensorflow.lite.** { *; }
-dontwarn com.google.ai.edge.litert.**
-dontwarn org.tensorflow.lite.**

# ONNX Runtime Mobile & OpenCV JNI
-keep class ai.onnxruntime.** { *; }
-keep class org.opencv.** { *; }
-dontwarn ai.onnxruntime.**
-dontwarn org.opencv.**

# Mozilla Rhino interpreted mode on Android ART
-keep class org.mozilla.javascript.** { *; }
-dontwarn org.mozilla.javascript.**
-dontwarn org.mozilla.classfile.**

# Optional embedded CPython reflection check in LocalRuntimeManager
-dontwarn com.chaquo.**


-dontwarn javax.lang.model.**
-dontwarn autovalue.shaded.**
-keep class com.google.mediapipe.** { *; }
-keep class com.google.protobuf.** { *; }
-keep class ai.onnxruntime.** { *; }
