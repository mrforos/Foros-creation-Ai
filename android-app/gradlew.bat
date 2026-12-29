@rem Gradle startup script for Windows
@if "%DEBUG%"=="" @echo off
set APP_HOME=%~dp0
set WRAPPER_JAR=%APP_HOME%gradle\wrapper\gradle-wrapper.jar

if not exist "%WRAPPER_JAR%" (
  where gradle >nul 2>nul
  if errorlevel 1 (
    echo ERROR: gradle-wrapper.jar missing. Open this project in Android Studio or install Gradle 8.9.
    exit /b 1
  )
  call gradle wrapper --gradle-version 8.9 --project-dir "%APP_HOME%"
)

if defined JAVA_HOME (
  set JAVA_EXE=%JAVA_HOME%\bin\java.exe
) else (
  set JAVA_EXE=java.exe
)

"%JAVA_EXE%" -Xmx2048m -classpath "%WRAPPER_JAR%" org.gradle.wrapper.GradleWrapperMain %*
