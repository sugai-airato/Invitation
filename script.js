{
  const C = window.CONFIG;
  const $ = (id) => document.getElementById(id);
  let token = ""; // パスワードが合った人に、Apps Scriptが渡す通行証

  // 失敗時は、Apps Scriptが返した理由を code に入れて投げる
  const call = async (data) => {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 30000);
    try {
      // text/plain にして、Apps Scriptが対応していないCORSの事前確認を避ける
      const res = await fetch(C.endpoint, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(data), signal: stop.signal });
      const json = await res.json();
      if (!json.ok) throw Object.assign(new Error("refused"), { code: json.error });
      return json;
    } finally { clearTimeout(timer); }
  };

  // 参加人数。表示中のページだけが30秒ごとに取りに行く
  let shown = 0;
  const people = (n) => { if ($("people") && Number.isInteger(n)) { shown = n; $("people").textContent = n; } };
  const watch = () => {
    if (!$("people")) return;
    if (!C.endpoint) { people(C.sampleCount); $("peopleNote").textContent = "見本の数字です。本番では「出席」と回答した同窓生の人数が、自動で更新されます。"; return; }
    const update = () => { if (!document.hidden) call({ action: "count", token }).then((j) => people(j.count), () => {}); };
    setInterval(update, 30000);
    document.addEventListener("visibilitychange", update);
  };

  // ページ本体。開催情報がそろってから1回だけ呼ぶ
  const run = () => {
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
    // 日付として読めない書き方(例: 2027年12月〇日)は、そのまま表示する
    date: start ? fmt(start, MD) : C.startsAt && C.startsAt.split(/\s/)[0],
    datetime: !start ? C.startsAt : `${fmt(start, { year: "numeric", ...MD })} ${fmt(start, { hour: "numeric", minute: "2-digit" })}から`,
    deadlineText: limit && fmt(limit, MD) + "まで",
  };
  document.querySelectorAll("[data-t]").forEach((e) => { if (text[e.dataset.t]) e.textContent = text[e.dataset.t]; });
  C.greeting.forEach((t) => { const p = document.createElement("p"); p.textContent = t; $("greeting").append(p); });
  C.classes.forEach((c) => $("klass").add(new Option(c, c)));
  if (C.venueMapUrl) { $("map").href = C.venueMapUrl; $("map").hidden = false; }
  if (C.contactUrl) $("contact").href = C.contactUrl;
  // 公式LINEのID(@で始まる)、友だち追加のURL、個人のLINE IDのどれでもよい
  const lineUrl = (id) => /^https:\/\/(line\.me|lin\.ee)\//.test(id) ? id : /^[@＠]/.test(id) ? "https://line.me/R/ti/p/%40" + encodeURIComponent(id.slice(1)) : "https://line.me/ti/p/~" + encodeURIComponent(id);
  const line = C.lineId ? lineUrl(C.lineId) : "";
  if (line) document.querySelectorAll("[data-line]").forEach((a) => { a.href = line; a.hidden = false; });
  if ($("tel") && C.phone) { $("tel").href = "tel:" + C.phone.replace(/[^\d+]/g, ""); $("tel").textContent = "電話 " + C.phone; $("tel").hidden = false; }
  if ($("mail") && C.mail) { $("mail").href = "mailto:" + C.mail; $("mail").textContent = C.mail; $("mail").hidden = false; }
  if ($("tel") && (line || C.phone || C.mail) && !C.contactText) $("contact").hidden = true;
  // 受付は開始の30分前から。開始時刻が書かれていれば、時刻で表示する
  const time = /(\d{1,2}):(\d{2})/.exec(C.startsAt || "");
  if ($("desk") && time) {
    const m = time[1] * 60 + Number(time[2]) - 30;
    $("desk").textContent = `受付は${Math.floor(m / 60)}時${m % 60 ? (m % 60) + "分" : ""}から`;
  }
  if ($("noAfter")) $("noAfter").hidden = Boolean(C.afterParty);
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
  const contact = () => `幹事(${C.organizer || "〇〇"})までお問い合わせください。${C.contactText ? "連絡方法: " + C.contactText : C.mail ? "メール: " + C.mail : C.phone ? "電話: " + C.phone : ""}`;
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

  const send = (data) => C.endpoint ? call({ action: "reply", token, ...data }) : new Promise((r) => setTimeout(r, 600)); // 送信先がなければ見本モード

  const show = (data, { bank, bankNote }) => {
    const rows = [["氏名", data.name + (data.maiden ? `(旧姓 ${data.maiden})` : "")], ["クラス", data.klass], ["出欠", data.attend], ["二次会", data.after], ["メール", data.email], ["メッセージ", data.message]];
    $("summary").replaceChildren(...rows.filter((r) => r[1]).map(([k, v]) => {
      const d = document.createElement("div"), t = document.createElement("dt"), s = document.createElement("dd");
      t.textContent = k; s.textContent = v; d.append(t, s); return d;
    }));
    $("stamp").textContent = data.attend;
    if ($("bankBox")) {
      $("bankBox").hidden = !bank || data.attend !== "出席";
      $("bank").textContent = (bank || "").split("、").join("\n");
      $("bankNote").textContent = bankNote || "";
    }
    if ($("lineBox")) {
      $("lineBox").hidden = !line || data.attend === "欠席";
      $("hello").textContent = `同窓会の件です。3年${data.klass}の${data.name}${data.maiden ? `(旧姓 ${data.maiden})` : ""}です。`;
      $("copy").textContent = "コピー";
    }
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
    try {
      const json = await send(data);
      people(json ? json.count : shown + (data.attend === "出席" ? 1 : 0));
      show(data, json || C);
    }
    catch (err) {
      if (err.code === "closed") { busy = false; return lock(); }
      if (err.code === "token") fail("パスワードの確認が必要になりました。入力内容を控えてから、ページを開き直してください。");
      else fail("送信を確認できませんでした。入力内容は残っています。電波のよい場所で、もう一度お試しください。うまくいかないときは、" + contact());
    }
    busy = $("send").disabled = false;
    $("send").textContent = "回答を送る";
  });
  if ($("copy")) $("copy").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText($("hello").textContent); $("copy").textContent = "コピー済み"; }
    catch { getSelection().selectAllChildren($("hello")); $("copy").textContent = "長押しでコピー"; }
  });
  $("again").addEventListener("click", () => { $("done").hidden = true; $("formView").hidden = false; el("name").focus(); });
  };

  const gate = $("gate");
  const KEY = "dousoukai-pass";
  const store = (v) => { try { v ? sessionStorage.setItem(KEY, v) : sessionStorage.removeItem(KEY); } catch {} };
  const saved = () => { try { return sessionStorage.getItem(KEY); } catch { return ""; } };
  const enter = (json) => {
    if (json) { token = json.token; store(token); Object.assign(C, json.event); }
    run();
    people(json && json.count);
    watch();
    document.body.classList.remove("locked");
    gate.hidden = true;
  };

  if (!gate) run();
  else {
    const input = $("pass"), button = $("open"), err = $("e-pass");
    const wait = (on) => { button.disabled = on; button.textContent = on ? "確認しています…" : "招待状を開く"; };
    const say = (msg) => { err.textContent = msg; input.setAttribute("aria-invalid", Boolean(msg)); };
    const MSG = {
      password: "名字が違うようです。ひらがなで、名字だけを入力してください。",
      busy: "間違いが続いたため、入力を一時的に止めています。10分ほどおいてから、もう一度お試しください。",
    };
    // 見本モードの照合用。本番ではApps Scriptが照合するので、ここは使われない
    const sample = (v) => (C.samplePasswords || []).includes(v.normalize("NFKC").replace(/\s/g, "").replace(/(先生|せんせい)$/, "").replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)));

    gate.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (button.disabled) return;
      if (!input.value.trim()) { say("先生の名字を入力してください。"); return input.focus(); }
      say(""); wait(true);
      try {
        if (C.endpoint) enter(await call({ action: "open", password: input.value }));
        else if (sample(input.value)) enter();
        else throw Object.assign(new Error("refused"), { code: "password" });
        scrollTo(0, 0);
        $("card").focus({ preventScroll: true });
      } catch (ex) {
        say(MSG[ex.code] || "確認できませんでした。電波のよい場所で、もう一度お試しください。");
        input.focus();
      }
      wait(false);
    });

    if (C.endpoint && saved()) {
      wait(true);
      call({ action: "open", token: saved() }).then(enter).catch((ex) => { if (ex.code === "token") store(""); }).finally(() => wait(false));
    }
  }
}
