/**
 * 同窓会ページの受け取り側(Google Apps Script)
 *
 * 1. スプレッドシートの「拡張機能」→「Apps Script」に、このファイルを貼り付ける
 * 2. 関数 setup を1回実行する(「設定」「回答」「集計」シートができる)
 * 3. 「設定」シートにパスワードと開催情報を入力する
 * 4. ウェブアプリとしてデプロイする(実行: 自分、アクセス: 全員)
 *
 * パスワードや会場は「設定」シートだけに書く。このファイルやGitHubには書かない。
 */
const SETTINGS = [
  // [項目名, プログラム内の名前, 書き方の説明]
  ["パスワード", "passwords", "ひらがな。複数ある場合は「、」で区切る。どれか1つが合えば開く"],
  ["学校名", "schoolName", ""],
  ["卒業年度", "graduation", "例: 平成〇年度卒業"],
  ["開始日時", "startsAt", "例: 2027-05-01T17:00 未定の間は「2027年12月〇日 18:00から」のような書き方でもよい"],
  ["回答締切日", "deadline", "例: 2027-04-10 (その日の23:59まで受付)"],
  ["会場名", "venueName", ""],
  ["会場の住所", "venueAddress", ""],
  ["地図のURL", "venueMapUrl", "Googleマップの共有リンク"],
  ["会費", "fee", "例: 6,000円"],
  ["支払い方法", "payment", ""],
  ["振込先", "bank", "「、」で区切ると改行される。「出席」と回答した人にだけ表示する"],
  ["振込の案内", "bankNote", "振込の期限や返金の条件。振込先と一緒に表示する"],
  ["クラス", "classes", "「、」で区切る"],
  ["二次会", "afterParty", "「あり」にすると、二次会の出欠も聞く"],
  ["幹事の表示名", "organizer", ""],
  ["LINE ID", "lineId", "公式LINEのID(@で始まる)。友だち追加のURL(https://lin.ee/ など)でもよい"],
  ["電話番号", "phone", "載せない場合は空にする"],
  ["メールアドレス", "mail", "問い合わせ用。載せない場合は空にする"],
  ["問い合わせ方法", "contactText", ""],
  ["問い合わせのURL", "contactUrl", "任意"],
];
const HEADERS = ["受信日時", "氏名", "旧姓", "クラス", "出欠", "二次会", "メール", "メッセージ"];
const SUMMARY = ["クラス", "氏名", "旧姓", "出欠", "二次会", "メール", "回答日時", "LINE交換", "入金", "メモ"];
const LIST_ROW = 5;        // 「集計」シートの一覧が始まる行
const MAX_MISSES = 40;     // この回数を間違えられたら、しばらく全員の入力を止める
const MISS_WINDOW = 600;   // 秒
const COUNT_CACHE = 15;    // 参加人数を数え直す間隔(秒)

function setup() {
  const book = SpreadsheetApp.getActive();
  const props = PropertiesService.getScriptProperties();
  props.setProperty("BOOK_ID", book.getId());
  if (!props.getProperty("SECRET")) props.setProperty("SECRET", Utilities.getUuid() + Utilities.getUuid());
  if (!book.getSheetByName("設定")) {
    const s = book.insertSheet("設定");
    const rows = [["項目", "内容", "書き方"]].concat(SETTINGS.map((r) => [r[0], r[1] === "classes" ? "A組、B組、C組、D組" : "", r[2]]));
    // 日付などが自動変換されないよう、すべて文字列として扱う
    s.getRange(1, 1, rows.length, 3).setNumberFormat("@").setValues(rows);
    s.setFrozenRows(1);
  }
  if (!book.getSheetByName("回答")) {
    const s = book.insertSheet("回答");
    s.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    s.setFrozenRows(1);
  }
  if (!book.getSheetByName("集計")) {
    const s = book.insertSheet("集計");
    s.getRange(1, 1, 1, 5).setValues([["出席", "欠席", "未定", "二次会に参加", "入金済み"]]);
    s.getRange(2, 1, 1, 5).setFormulas([['=COUNTIF(D5:D,"出席")', '=COUNTIF(D5:D,"欠席")', '=COUNTIF(D5:D,"未定")', '=COUNTIF(E5:E,"参加")', "=COUNTIF(I5:I,TRUE)"]]);
    s.getRange(LIST_ROW - 1, 1, 1, SUMMARY.length).setValues([SUMMARY]);
    s.setFrozenRows(LIST_ROW - 1);
  }
}

function doPost(e) {
  let result;
  try {
    const data = JSON.parse(e.postData.contents);
    const conf = readSettings_();
    if (data.action === "open") result = open_(data, conf);
    else if (data.action === "reply") result = reply_(data, conf);
    else if (data.action === "count") result = data.token === token_(conf) ? { ok: true, count: count_() } : { ok: false, error: "token" };
    else result = { ok: false, error: "input" };
  } catch (err) {
    console.error(err);
    result = { ok: false, error: "server" };
  }
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

function book_() {
  return SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty("BOOK_ID"));
}

function readSettings_() {
  const names = {};
  SETTINGS.forEach((r) => { names[r[0]] = r[1]; });
  const raw = {};
  book_().getSheetByName("設定").getDataRange().getDisplayValues().forEach((r) => { if (names[r[0]]) raw[names[r[0]]] = r[1].trim(); });
  const list = (s) => (s || "").split(/[、,,\n]/).map((x) => x.trim()).filter(Boolean);
  raw.passwords = list(raw.passwords).map(normalize_).filter(Boolean);
  raw.classes = list(raw.classes);
  raw.afterParty = raw.afterParty === "あり";
  return raw;
}

// カタカナや空白、「先生」の有無で弾かれないようにそろえる
function normalize_(s) {
  return String(s || "").normalize("NFKC").replace(/\s/g, "").replace(/(先生|せんせい)$/, "")
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

// パスワードを変えると、以前の合い言葉で開いた人の通行証も無効になる
function token_(conf) {
  const secret = PropertiesService.getScriptProperties().getProperty("SECRET");
  if (!secret) throw new Error("setup が実行されていません");
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(conf.passwords.join("|"), secret, Utilities.Charset.UTF_8));
}

function open_(data, conf) {
  if (!conf.passwords.length) return { ok: false, error: "server" };
  if (data.token) {
    if (data.token !== token_(conf)) return { ok: false, error: "token" };
  } else {
    const miss = withLock_(() => {
      const cache = CacheService.getScriptCache();
      const n = Number(cache.get("misses") || 0);
      if (n >= MAX_MISSES) return "busy";
      if (conf.passwords.includes(normalize_(String(data.password || "").slice(0, 50)))) return "";
      cache.put("misses", String(n + 1), MISS_WINDOW);
      return "password";
    });
    if (miss) return { ok: false, error: miss };
  }
  const event = Object.assign({}, conf);
  delete event.passwords;
  delete event.bankNote;
  delete event.bank; // 口座は「出席」の回答への返事でだけ渡す
  return { ok: true, token: token_(conf), event: event, count: count_() };
}

// 同じ人(氏名・旧姓・クラスが同じ)の回答は、最後の1件だけを使う
function key_(name, maiden, klass) {
  return [name, maiden, klass].map((x) => String(x).normalize("NFKC").replace(/\s/g, "")).join("|");
}

function latest_() {
  const s = book_().getSheetByName("回答");
  const last = s.getLastRow();
  const map = {};
  if (last > 1) {
    s.getRange(2, 1, last - 1, HEADERS.length).getDisplayValues().forEach((r) => { if (r[1]) map[key_(r[1], r[2], r[3])] = r; });
  }
  return map;
}

// 「出席」の人数だけを返す(名前は返さない)
function count_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get("count");
  if (hit !== null) return Number(hit);
  const map = latest_();
  const n = Object.keys(map).filter((k) => map[k][4] === "出席").length;
  cache.put("count", String(n), COUNT_CACHE);
  return n;
}

// 「集計」シートを最新の回答に合わせる。幹事が手で付ける「LINE交換」「入金」「メモ」は人ごとに引き継ぐ
function updateSummary() {
  withLock_(writeSummary_);
}

function writeSummary_() {
  const s = book_().getSheetByName("集計");
  const width = SUMMARY.length;
  const old = Math.max(0, s.getLastRow() - LIST_ROW + 1);
  const marks = {};
  const order = [];
  if (old) {
    s.getRange(LIST_ROW, 1, old, width).getValues().forEach((r) => {
      if (!r[1]) return;
      const k = key_(r[1], r[2], r[0]);
      marks[k] = r.slice(7);
      order.push(k);
    });
  }
  const map = latest_();
  const keys = order.filter((k) => map[k]).concat(Object.keys(map).filter((k) => !marks[k]));
  const rows = keys.map((k) => {
    const [at, name, maiden, klass, attend, after, email] = map[k];
    return [klass, name, maiden, attend, after, email, at].map(safe_).concat(marks[k] || [false, false, ""]);
  });
  while (rows.length < old) rows.push(["", "", "", "", "", "", "", "", "", ""]); // 消えた人の行を空にする
  if (!rows.length) return;
  const lack = LIST_ROW + rows.length - 1 - s.getMaxRows();
  if (lack > 0) s.insertRowsAfter(s.getMaxRows(), lack);
  s.getRange(LIST_ROW, 1, rows.length, 7).setNumberFormat("@");
  if (keys.length) s.getRange(LIST_ROW, 8, keys.length, 2).insertCheckboxes();
  s.getRange(LIST_ROW, 1, rows.length, width).setValues(rows);
}

// スプレッドシートを開いたときに、手動で集計し直すメニューを出す
function onOpen() {
  SpreadsheetApp.getUi().createMenu("同窓会").addItem("集計を更新", "updateSummary").addToUi();
}

// 数式として実行させない
function safe_(s) {
  return /^[=+\-@'\t]/.test(s) ? "'" + s : s;
}

function reply_(data, conf) {
  if (!conf.passwords.length || data.token !== token_(conf)) return { ok: false, error: "token" };
  if (data.website) return { ok: true }; // 自動投稿には成功したように見せ、保存しない
  if (conf.deadline) {
    const limit = new Date(conf.deadline + "T23:59:59+09:00");
    if (isNaN(limit)) throw new Error("回答締切日の書き方が正しくありません");
    if (new Date() > limit) return { ok: false, error: "closed" };
  }
  const get = (k) => String(data[k] == null ? "" : data[k]).trim();
  const v = { name: get("name"), maiden: get("maiden"), klass: get("klass"), attend: get("attend"), after: conf.afterParty ? get("after") : "", email: get("email"), message: get("message") };
  const valid = v.name && v.name.length <= 50 && v.maiden.length <= 50 && v.message.length <= 500
    && conf.classes.includes(v.klass) && ["出席", "欠席", "未定"].includes(v.attend)
    && (!conf.afterParty || ["参加", "不参加", "未定"].includes(v.after))
    && (!v.email || (v.email.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(v.email)));
  if (!valid) return { ok: false, error: "input" };

  const row = [v.name, v.maiden, v.klass, v.attend, v.after, v.email, v.message].map(safe_);
  withLock_(() => {
    const s = book_().getSheetByName("回答");
    const n = s.getLastRow() + 1;
    if (n > s.getMaxRows()) s.insertRowAfter(s.getMaxRows());
    s.getRange(n, 2, 1, row.length).setNumberFormat("@").setValues([row]);
    s.getRange(n, 1).setNumberFormat("yyyy/mm/dd hh:mm:ss").setValue(new Date());
    SpreadsheetApp.flush();
    CacheService.getScriptCache().remove("count");
    // 集計に失敗しても、保存できた回答は受け付ける(メニューの「集計を更新」で直せる)
    try { writeSummary_(); } catch (err) { console.error(err); }
  });
  const result = { ok: true, count: count_() };
  if (v.attend === "出席" && conf.bank) { result.bank = conf.bank; result.bankNote = conf.bankNote; }
  return result;
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}
