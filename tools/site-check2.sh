#!/bin/bash
H=aushadhi.cprecnepal.org.np
UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36'
echo "== Error page text (/)"; curl -s -A "$UA" https://$H/ | sed -e 's/<style.*<\/style>//' -e 's/<[^>]*>/ /g' | tr -s ' \n' ' ' | head -c 600; echo
echo "== Headers (/)"; curl -sSI -A "$UA" https://$H/ | grep -iE '^(HTTP|server|cf-ray|x-goog|content-type|set-cookie|alt-svc|via|x-github|x-served)' 
echo "== Apps Script directly, no parameters"; curl -sL -A "$UA" "$(grep -o 'const API = "[^"]*' index.html | cut -d'"' -f2)" | sed -e 's/<style.*<\/style>//' -e 's/<[^>]*>/ /g' | tr -s ' \n' ' ' | head -c 300; echo
echo "== GitHub Pages origin directly (bypassing Cloudflare)"
for p in / /login /dashboard /tailwind.css /robots.txt /sitemap.xml /nope; do
  printf "%-14s " $p; curl -sk -o /tmp/b -w "%{http_code} %{size_download}B %{content_type} server=%header{server}\n" -A "$UA" --resolve $H:443:185.199.108.153 https://$H$p; done
printf "GitHub Pages / version: "; curl -sk -A "$UA" --resolve $H:443:185.199.108.153 https://$H/ | grep -o "APP_VERSION = '[0-9.]*'"
printf "GitHub Pages cert: "; echo | openssl s_client -connect 185.199.108.153:443 -servername $H 2>/dev/null | openssl x509 -noout -subject -enddate 2>/dev/null | tr '\n' ' '; echo
echo "== cprec-nepal.github.io/pharmaCPREC-Nepal/"; curl -sI -A "$UA" https://cprec-nepal.github.io/pharmaCPREC-Nepal/ | grep -iE '^(HTTP|location)'
echo "== /live/ws/upcoming"; curl -s -A "$UA" https://$H/live/ws/upcoming | head -c 200; echo
