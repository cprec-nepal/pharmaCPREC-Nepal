#!/bin/bash
UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36'
for u in https://aushadhi.mthapaliya0512.workers.dev/ https://aushadhi.mthapaliya0512.workers.dev/live/ws/upcoming https://pharmacprec-nepal.mthapaliya0512.workers.dev/ https://pharmacprec-nepal.mthapaliya0512.workers.dev/live/ws/upcoming https://aushadhi.cprecnepal.org.np/live/ws/upcoming; do
  printf "%s → " $u; curl -s -o /tmp/b -w "%{http_code} %{size_download}B %{content_type}" -A "$UA" "$u"; printf " | %s\n" "$(head -c 120 /tmp/b | tr -s '\n ' ' ')"; done
echo "== GET / title"; curl -s -A "$UA" https://aushadhi.cprecnepal.org.np/ | grep -o '<title>[^<]*'; curl -s -A "$UA" https://aushadhi.cprecnepal.org.np/ | grep -oE 'Sorry[^<]{0,120}|unable[^<]{0,120}|Page [Nn]ot [Ff]ound[^<]{0,60}' | head -3
