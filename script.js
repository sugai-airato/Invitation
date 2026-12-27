{
  const C = window.CONFIG;
  const $ = (id) => document.getElementById(id);
  const form = $("form");
  const DAY = 86400000;

  // 日付はすべて日本時間で扱う
  const parse = (s) => { const d = s ? new Date(s + "+09:00") : null; return d && !isNaN(d) ? d : null; };
  const fmt = (d, o) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", ...o }).format(d);
  const MD = { month: "long", day: "numeric", weekday: "short" };
  const start = parse(C.startsAt);
  const limit = parse(C.deadline && C.deadline + "T23:59:59");
  const closed = () => limit && Date.now() > limit.getTime();

  // 設定値を表示する。空の項目はHTMLに書いた「〇〇」のまま残す
  const text = {
    ...C,
    date: start && fmt(start, MD),
    datetime: start && `${fmt(start, { year: "numeric", ...MD })} ${fmt(start, { hour: "numeric", minute: "2-digit" })}から`,
    deadlineText: limit && fmt(limit, MD) + "まで",
  };
  document.querySelectorAll("[data-t]").forEach((e) => { if (text[e.dataset.t]) e.textContent = text[e.dataset.t]; });
  C.greeting.forEach((t) => { const p = document.createElement("p"); p.textContent = t; $("greeting").append(p); });
  C.classes.forEach((c) => $("klass").add(new Option(c, c)));
  if (C.venueMapUrl) { $("map").href = C.venueMapUrl; $("map").hidden = false; }
  if (C.contactUrl) $("contact").href = C.contactUrl;
  $("after").hidden = $("after").disabled = !C.afterParty;
  $("demo").hidden = Boolean(C.endpoint);

  if (limit) {
    const today = Math.floor((Date.now() + DAY * 9 / 24) / DAY);
    const last = Math.floor((limit.getTime() + DAY * 9 / 24) / DAY);
    if (closed()) $("count").textContent = "回答は しめきりました";
    else if (last === today) $("count").textContent = "しめきりは 今日です";
    else $("count").querySelector("b").textContent = last - today;
  }

  const fail = (msg) => { $("fail").textContent = msg; $("fail").hidden = !msg; };
  const contact = () => `幹事(${C.organizer || "〇〇"})までお問い合わせください。${C.contactText ? "連絡方法: " + C.contactText : ""}`;
  const lock = () => { $("send").disabled = true; $("send").textContent = "回答は締め切りました"; fail("回答の受付は終了しました。" + contact()); };
  if (closed()) lock();

  // form.name はフォーム自身の属性と衝突しうるため、要素の取得は elements を使う
  const el = (n) => form.elements[n];
  const RULES = {
    name: () => el("name").value.trim() ? "" : "氏名を入力してください。",
    klass: () => el("klass").value ? "" : "クラスを選んでください。",
    attend: () => el("attend").value ? "" : "出席・欠席・未定から選んでください。",
    after: () => !C.afterParty || el("after").value ? "" : "参加・不参加・未定から選んでください。",
    email: () => el("email").validity.valid ? "" : "メールアドレスの形を確認してください。",
  };
  const check = (n) => {
    const msg = RULES[n]();
    $("e-" + n).textContent = msg;
    const c = el(n);
    if (c.tagName) c.setAttribute("aria-invalid", Boolean(msg));
    return !msg;
  };
  form.addEventListener("change", (e) => { const n = e.target.name; if (RULES[n] && $("e-" + n).textContent) check(n); });

  const send = async (data) => {
    if (!C.endpoint) return new Promise((r) => setTimeout(r, 600)); // 見本モード
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 30000);
    try {
      // text/plain にして、Apps Scriptが対応していないCORSの事前確認を避ける
      const res = await fetch(C.endpoint, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(data), signal: stop.signal });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || "failed");
    } finally { clearTimeout(timer); }
  };

  const show = (data) => {
    const rows = [["氏名", data.name + (data.maiden ? `(旧姓 ${data.maiden})` : "")], ["クラス", data.klass], ["出欠", data.attend], ["二次会", data.after], ["メール", data.email], ["メッセージ", data.message]];
    $("summary").replaceChildren(...rows.filter((r) => r[1]).map(([k, v]) => {
      const d = document.createElement("div"), t = document.createElement("dt"), s = document.createElement("dd");
      t.textContent = k; s.textContent = v; d.append(t, s); return d;
    }));
    $("stamp").textContent = data.attend;
    if (!C.endpoint) $("doneTitle").textContent = "送信後の画面(見本)";
    $("doneText").textContent = !C.endpoint ? "実際には送信されていません。本番では、ここに受付完了のメッセージが出ます。"
      : { 出席: "当日お会いできるのを楽しみにしています。", 欠席: "ご連絡ありがとうございます。またの機会にお会いしましょう。", 未定: "予定が決まったら、締切までにもう一度回答してください。" }[data.attend];
    $("formView").hidden = true;
    $("done").hidden = false;
    $("done").focus({ preventScroll: true });
    $("rsvp").scrollIntoView();
  };

  let busy = false;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    if (closed()) return lock();
    fail("");
    const bad = Object.keys(RULES).filter((n) => !check(n));
    if (bad.length) { const c = el(bad[0]); (c.tagName ? c : c[0]).focus(); return; }
    const data = Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, v.trim()]));
    busy = $("send").disabled = true;
    $("send").textContent = "送信しています…";
    try { await send(data); show(data); }
    catch { fail("送信を確認できませんでした。入力内容は残っています。電波のよい場所で、もう一度お試しください。うまくいかないときは、" + contact()); }
    busy = $("send").disabled = false;
    $("send").textContent = "回答を送る";
  });
  $("again").addEventListener("click", () => { $("done").hidden = true; $("formView").hidden = false; el("name").focus(); });
}
