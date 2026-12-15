/**
 * 交通時間：行程表「住宿」那一列用的自訂公式，算從上一站到這間住宿要多久。
 *
 *   =GOOGLEMAPS_DURATION(起點, 終點, "transit")      大眾運輸
 *   =GOOGLEMAPS_DURATION(起點, 終點, "driving")      開車
 *   =GOOGLEMAPS_DURATION(起點, 終點, "auto", 路上交通那幾列, 這天是第幾欄)
 *       看這天的路上交通有沒有租車、開車（包含合併好幾天的「租車」），有就算開車，沒有就算大眾運輸。
 *       範本建好的試算表用的就是這個。
 *
 * 用 Apps Script 內建的 Google 地圖服務（Maps.newDirectionFinder），不用金鑰、不另外收費，
 * 額度算在打開試算表的帳號。結果快取 6 小時，同一組起點、終點不會一直重查。
 * 回傳 Google 地圖的英文寫法（例如「1 hour 20 mins」），網頁會換成中文顯示「從上一站約…」。
 * 地址空白、查不到路線、額度用完都回空白，不在格子裡顯示錯誤。
 * 大眾運輸查的是「現在出發」的班次，半夜查可能查不到或比較久。
 *
 * 做法參考 labnol 的 Google Maps Formulas for Sheets（北海道行程表的 GOOGLEMAPS_DURATION）。
 */
var CAR_RE_ = /租車|レンタカー|自駕|開車|rent.?a.?car|car rental/i; // 跟網頁 app.js 的 isCar 一樣

function GOOGLEMAPS_DURATION(origin, destination, mode, groundRows, dayCol) {
  var from = String(origin || '').trim();
  var to = String(destination || '').trim();
  if (!from || !to) return '';
  var m = String(mode || 'driving').toLowerCase();
  if (m === 'auto') m = travelModeFor_(groundRows, dayCol);
  if (['driving', 'transit', 'walking', 'bicycling'].indexOf(m) < 0) m = 'driving';
  var cache = CacheService.getDocumentCache();
  var key = 'duration:' + Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5,
    [from.toLowerCase(), to.toLowerCase(), m].join('\n'), Utilities.Charset.UTF_8));
  var hit = cache && cache.get(key);
  if (hit !== null && hit !== undefined) return hit;
  try {
    var res = Maps.newDirectionFinder().setOrigin(from).setDestination(to).setMode(m).getDirections();
    var leg = res && res.routes && res.routes[0] && res.routes[0].legs && res.routes[0].legs[0];
    var text = (leg && leg.duration && leg.duration.text) || '';
    if (cache) cache.put(key, text, 21600); // 6 小時（上限）；查不到路線也記著，免得一直重查
    return text;
  } catch (e) {
    return ''; // 額度用完、地址查不到：留空，過一陣子重新整理就會再查
  }
}

/**
 * 這天（dayCol，第幾欄，A 欄是 1）開車還是大眾運輸：路上交通那幾列裡，蓋到這一欄的格子
 * （本身在這欄，或是合併好幾天、範圍包含這欄）寫了租車、開車就算開車。
 * groundRows 是那幾列的值，當參數傳進來是為了改交通時公式會重算；合併範圍要從試算表讀。
 */
function travelModeFor_(groundRows, dayCol) {
  var col = Number(dayCol) || 0;
  if (!col) return 'transit';
  var texts = null;
  try {
    var sh = SpreadsheetApp.getActiveSheet(); // 公式所在的分頁
    var rows = groundBlock_(sh);
    if (rows) {
      var n = rows[1] - rows[0] + 1;
      texts = sh.getRange(rows[0], col, n, 1).getValues().map(function (x) { return String(x[0]); });
      sh.getRange(rows[0], 1, n, sh.getLastColumn()).getMergedRanges().forEach(function (r) {
        if (r.getColumn() <= col && col <= r.getLastColumn()) texts.push(String(r.getCell(1, 1).getValue()));
      });
    }
  } catch (e) {
    texts = null; // 讀不到試算表：改看傳進來的值
  }
  if (!texts) {
    // 傳進來的是 B 欄起的那幾列，這天是第 col - 1 個（看不到合併範圍，只看這天自己的格子）
    texts = (groundRows && groundRows.map ? groundRows : []).map(function (row) { return String(row && row.map ? row[col - 2] : row); });
  }
  return texts.some(function (t) { return CAR_RE_.test(t); }) ? 'driving' : 'transit';
}

/** 行程表 A 欄「路上交通」那幾列：從標籤那列到「住宿」之前，可以有好幾段，每段各有自己的 Price 列（範本是第 10–14 列） */
function groundBlock_(sh) {
  var labels = sh.getRange(1, 1, Math.min(sh.getLastRow(), 60), 1).getValues().map(function (x) { return String(x[0]).trim(); });
  var start = labels.indexOf('路上交通');
  if (start < 0) return null;
  var end = labels.indexOf('住宿', start);
  if (end < 0) {
    end = start + 1;
    while (end < labels.length && !labels[end]) end++;
  }
  return [start + 1, end]; // 1 起算的第一列、最後一列
}
