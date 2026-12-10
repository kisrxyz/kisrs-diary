#!/bin/sh
# Проверка дневника на iPhone 15 Pro в симуляторе Xcode: настоящий Safari, касания, экранная клавиатура.
#   tools/ios-sim/run.sh [scroll|menu|pages|thoughts|home|sync|book|all] [light|dark]
# Собирает приложение, кладёт рядом тестовую копию с выдуманными записями и отладочной плашкой (порт 4175),
# прогоняет проверку и пишет скриншоты и видео в tools/ios-sim/.out/<проверка>/.
# sync — отдельная сборка, которая ходит в поддельный GitHub на этом Mac (fake-github.mjs, порт 4176).
# Ей нужен безопасный адрес (шифрование есть только там), поэтому она открывается на 127.0.0.1:4177,
# без service worker. Так же открывается book: окно «Поделиться» с файлом PDF Safari даёт только на безопасном адресе.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$HERE/../.."
OUT="$HERE/.out"
WEB="$OUT/web"
PORT=4175
WHAT=${1:-all}
THEME=${2:-light}
DEVICE="iPhone 15 Pro (diary)"
# Адрес Mac в Wi-Fi, как у телефона. Не 127.0.0.1: там Safari считает адрес безопасным, включает service worker,
# и тот показывает закэшированную страницу прошлого прогона.
HOST=$(ipconfig getifaddr en0 || ipconfig getifaddr en1)
URL="http://$HOST:$PORT/"

# 1. Сборка и тестовая копия: при первом открытии сама заполняется выдуманными записями (seed.html).
mkdir -p "$OUT"
SECURE=
if [ "$WHAT" = sync ] || [ "$WHAT" = book ]; then SECURE=1; HOST=127.0.0.1; PORT=4177; URL="http://$HOST:$PORT/"; fi
if [ "$WHAT" = sync ]; then
  (cd "$ROOT" && VITE_GITHUB_API=http://127.0.0.1:4176 npx vite build --outDir "$OUT/build-sync" --emptyOutDir > /dev/null)
  BUILD="$OUT/build-sync"
else
  (cd "$ROOT" && npm run build > /dev/null)
  BUILD="$ROOT/dist"
fi
rm -rf "$WEB"; cp -R "$BUILD" "$WEB"; cp "$HERE/seed.html" "$HERE/overlay.js" "$WEB/"
[ -n "$SECURE" ] && rm -f "$WEB/sw.js" "$WEB"/workbox-*.js
# Каждый прогон — с чистого дневника: выдуманные записи, без синхронизации и удалённого.
# «В этот день» внизу ленты видна только в проверке book: остальные нажимают на записи там, где стоит карточка.
RUNID=$(date +%s)
OTD="localStorage.removeItem('kd-otd-hidden')"
[ "$WHAT" = book ] || OTD="var d=new Date(),p=function(n){return String(n).padStart(2,'0')};localStorage.setItem('kd-otd-hidden',d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate()))"
sed -e "s#<head>#<head><script>localStorage.setItem('kd-theme','$THEME');localStorage.setItem('kd-read','scroll');$OTD;if(localStorage.getItem('kd-seeded')!=='$RUNID'){localStorage.setItem('kd-seeded','$RUNID');location.replace('/seed.html');}</script>#" \
    -e 's#</body>#<script src="/overlay.js"></script></body>#' "$BUILD/index.html" > "$WEB/index.html"
# Без кэша: иначе Safari покажет страницу прошлого прогона (с другой темой или старой сборкой).
python3 -c "
import functools, http.server
class H(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()
    def log_message(self, *a): pass
http.server.ThreadingHTTPServer(('$HOST', $PORT), functools.partial(H, directory='$WEB')).serve_forever()
" &
SERVER=$!
FAKE=
if [ "$WHAT" = sync ]; then node "$HERE/fake-github.mjs" 4176 & FAKE=$!; fi
trap 'kill $SERVER $FAKE 2>/dev/null' EXIT

# 2. Симулятор: свой iPhone 15 Pro, чужие не трогаем.
UDID=$(xcrun simctl list devices available | grep "$DEVICE" | grep -oE '[0-9A-F-]{36}' | head -1)
[ -n "$UDID" ] || UDID=$(xcrun simctl create "$DEVICE" com.apple.CoreSimulator.SimDeviceType.iPhone-15-Pro)
xcrun simctl boot "$UDID" 2> /dev/null || true
xcrun simctl bootstatus "$UDID" -b > /dev/null

# 3. Тест (UI-тест Xcode управляет Safari).
xcodebuild -project "$HERE/Probe.xcodeproj" -scheme UITests -destination "id=$UDID" -derivedDataPath "$OUT/dd" build-for-testing -quiet

run() {
  NAME=$1; TEST=$2
  rm -rf "${OUT:?}/$NAME"; mkdir -p "$OUT/$NAME"
  xcrun simctl terminate "$UDID" com.apple.mobilesafari 2> /dev/null || true
  sleep 1; xcrun simctl openurl "$UDID" "$URL?run=$(date +%s)"; sleep 6
  xcrun simctl io "$UDID" recordVideo --codec h264 --force "$OUT/$NAME/video.mp4" > /dev/null 2>&1 &
  REC=$!; sleep 1
  TEST_RUNNER_KD_OUT="$OUT/$NAME/" xcodebuild -project "$HERE/Probe.xcodeproj" -scheme UITests -destination "id=$UDID" \
    -derivedDataPath "$OUT/dd" test-without-building -only-testing:UITests/DiaryUITests/$TEST 2>&1 | grep -E "error:|Test Case .*(passed|failed)" || true
  kill -INT $REC; wait $REC 2> /dev/null || true
  echo "$NAME → $OUT/$NAME: $(ls "$OUT/$NAME" | tr '\n' ' ')"
}
case $WHAT in
  scroll) run scroll-$THEME testScroll ;;
  menu) run menu-$THEME testMenu ;;
  pages) run pages-$THEME testPages ;;
  home) run home-$THEME testHome ;;
  thoughts) run thoughts-$THEME testThoughts ;;
  sync) run sync-$THEME testSync ;;
  book) run book-$THEME testBook ;;
  all) run scroll-$THEME testScroll; run menu-$THEME testMenu; run pages-$THEME testPages; run thoughts-$THEME testThoughts; run home-$THEME testHome ;;
esac
