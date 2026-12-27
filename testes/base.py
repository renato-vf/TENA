"""O que todos os testes usam: onde está o app montado, o Chrome e a pasta das imagens."""
import os, pathlib

_AQUI = pathlib.Path(__file__).resolve().parent
APP = (_AQUI.parent / 'dist' / 'index.html').as_uri()  # npm run build
APP_IPHONE = str(_AQUI.parent / 'dist-iphone')  # npm run build:iphone
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
CODIGOS = str(_AQUI / 'codigos.txt')  # boletos e Pix inventados, para o leitor de códigos
ANTIGO = str(_AQUI / 'antigo.compasso')  # planilha feita na versão 1
SAIDA = str(_AQUI / 'saida')  # imagens e arquivos que os testes geram (fora do repositório)
os.makedirs(SAIDA, exist_ok=True)
