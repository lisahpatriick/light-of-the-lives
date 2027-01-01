@echo off
setlocal
cd /d "%~dp0"

where java >nul 2>nul
if errorlevel 1 (
  echo Java haijapatikana. Sakinisha JDK 17 au zaidi, kisha fungua faili hii tena.
  pause
  exit /b 1
)

where javac >nul 2>nul
if errorlevel 1 (
  echo Javac haijapatikana. Mfumo huu unahitaji JDK 17 au zaidi.
  pause
  exit /b 1
)

javac -encoding UTF-8 ChurchServer.java
if errorlevel 1 (
  echo Java backend haikuweza kutengenezwa.
  pause
  exit /b 1
)

set "CHURCH_BOOTSTRAP_OUTPUT="
for /f "delims=" %%P in ('java ChurchServer --prepare-password') do set "CHURCH_BOOTSTRAP_OUTPUT=%%P"
if defined CHURCH_BOOTSTRAP_OUTPUT (
  set "CHURCH_ADMIN_PASSWORD=%CHURCH_BOOTSTRAP_OUTPUT%"
  echo Nenosiri la usanidi wa msimamizi mkuu: %CHURCH_BOOTSTRAP_OUTPUT%
) else (
  set "CHURCH_ADMIN_PASSWORD="
  echo Msimamizi mkuu tayari amesajiliwa. Ingia kwa akaunti yako ya admin.
)
start "Church Java Server" /min java -Dfile.encoding=UTF-8 ChurchServer
timeout /t 2 /nobreak >nul
start "" "http://127.0.0.1:8001/"
start "" "http://127.0.0.1:8001/admin.html"
