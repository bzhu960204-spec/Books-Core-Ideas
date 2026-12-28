@echo off
powershell -ExecutionPolicy Bypass -File "%~dp0build-apk.ps1" %*
