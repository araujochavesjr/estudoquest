@echo off
setlocal
cd /d "%~dp0"

set "PY=.venv\Scripts\python.exe"
if not exist "%PY%" (
    echo Nao encontrei %PY%.
    echo Rode este arquivo na pasta do BancoQuestoes.
    pause
    exit /b 1
)

rem Chave: variavel de ambiente, depois chave_api.txt, depois pergunta.
if not defined API_DAS_QUESTOES_KEY (
    if exist "chave_api.txt" (
        for /f "usebackq delims=" %%k in ("chave_api.txt") do set "API_DAS_QUESTOES_KEY=%%k"
    )
)
if not defined API_DAS_QUESTOES_KEY (
    set /p API_DAS_QUESTOES_KEY=Cole a chave da API e tecle Enter:
)

"%PY%" "%~dp0importar_api_questoes.py" --banca CEBRASPE --ano 2023 --intervalo 1
set "CODIGO=%ERRORLEVEL%"

echo.
if "%CODIGO%"=="0" (
    echo Rodada concluida.
) else (
    echo A rodada parou. Leia a mensagem acima.
)
echo Aperte uma tecla para fechar.
pause >nul
endlocal
