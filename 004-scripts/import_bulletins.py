# -*- coding: utf-8 -*-
"""
法務部矯正署彰化監獄戒護業務查詢系統 — 116年起每月 Word 宣達事項「只增不蓋」累加匯入工具
特性：
1. 永久不碰 bulletins-data.js（100年～115年12月基礎資料庫）。
2. 讀取既有 custom-bulletins.js 內的 extraItems，保留所有先前月份資料，僅附加不重複的新條目。
3. 讀不到既有資料時一律中止（不再靜默清空），寫入前自動備份至「備份/」，寫入成功後才封存 Word 原檔。
4. 支援 .docx 與 .doc（自動呼叫本機 Word 轉檔）表格解析，並將已匯入檔案移至「已匯入封存」。
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INBOX_DIR = os.path.join(BASE_DIR, "待匯入新宣達")
ARCHIVE_DIR = os.path.join(INBOX_DIR, "已匯入封存")
CUSTOM_JS = os.path.join(BASE_DIR, "003-網頁運行檔", "custom-bulletins.js")
BACKUP_DIR = os.path.join(BASE_DIR, "備份")

GROUPS = ["安全督導組", "矯正醫療組", "綜合規劃組", "後勤資源組", "教化輔導組"]

CATEGORY_RULES = [
    ("ch16", ["死刑"]),
    ("ch15", ["死亡", "相驗", "亡故", "病逝", "身亡"]),
    ("ch13", ["假釋", "假審會", "撤銷假釋"]),
    ("ch14", ["釋放", "更刑", "誤釋", "更生保護", "期滿出監", "接續執行"]),
    ("ch12", ["陳情", "申訴", "訴狀", "起訴", "行政訴訟", "國家賠償", "監察院", "投書"]),
    ("ch09", ["接見", "通信", "書信", "郵包", "家屬", "懇親", "遠距接見", "行動接見", "電話接見", "律師接見"]),
    ("ch10", ["保管", "保管金", "零用金", "財物", "遺留物", "匯入款"]),
    ("ch11", ["違規", "懲罰", "獎勵", "返家探視", "賠償", "和解", "記點"]),
    ("ch08", ["醫療", "健保", "傳染病", "結核病", "保外醫治", "愛滋", "HIV", "備用藥品", "藥品", "診間", "醫護", "看診", "衛生", "自殺防治", "自傷", "精神", "戒斷", "健康照護", "健康檢查", "吸菸", "吸菸區", "戒菸", "菸害", "監獄行刑法第58條", "監獄行刑法第五十八條", "懷胎", "分娩"]),
    ("ch05", ["作業", "視同作業", "職業訓練", "職訓", "勞作金", "實習材料", "技能訓練", "工場"]),
    ("ch06", ["教化", "輔導", "文康", "書展", "圖書", "宗教", "處遇課程", "累進處遇", "家庭支持", "修復式司法", "性侵害", "家庭聯絡", "家庭聯繫", "受刑人教育", "收容人教育", "輔導教育", "高關懷家庭"]),
    ("ch07", ["給養", "飲食", "副食", "伙食", "合作社", "被服", "服制", "飲水", "購買", "主、副食品", "主副食品", "副食品", "進貨查驗", "食材"]),
    ("ch02", ["入監", "新收", "收監", "區隔調查", "接收", "施用毒品", "管理資訊系統", "和緩處遇", "作息處遇"]),
    ("ch03", ["監禁", "舍房", "獨居", "跨性別", "和室", "移監", "收容處所", "外役監", "遴選"]),
    ("ch04", ["戒護", "戒具", "手銬", "腳鐐", "聯鎖", "保護室", "鎮靜室", "器械", "警械", "安檢", "安全檢查", "違禁品", "毒品", "手機", "巡查", "巡邏", "監視", "監控", "外醫", "借提", "提訊", "解還", "應變", "脫逃", "暴行", "囚情", "囚情動態", "通報", "督勤", "督導查察", "實彈射擊", "機動勤務", "矯正戰技", "戰技手冊", "有異狀", "發病"]),
    ("ch01", ["總則", "訓練", "演習", "資安", "資訊安全", "個資", "專款", "經費", "採購", "聯絡", "銜牌", "勤務"]),
]

KEYWORD_POOL = [
    "戒具", "保護室", "違禁品", "安檢", "手機", "毒品", "通報", "囚情", "自殺防治",
    "巡查", "監視器", "接見", "通信", "外醫", "移監", "外役監", "保外醫治",
    "視同作業", "跨性別", "幫派", "傳染病", "健保", "醫療", "假釋", "職訓",
    "處遇", "資安", "個資", "勤務", "督勤", "訓練", "經費", "合作社", "吸菸區"
]


def classify_category(text: str) -> str:
    scores = {cat: sum(1 for kw in kws if kw in text) for cat, kws in CATEGORY_RULES}
    scores = {k: v for k, v in scores.items() if v > 0}
    return max(scores.items(), key=lambda x: (x[1], x[0] != "ch01"))[0] if scores else "ch01"


def extract_keywords(text: str, group: str) -> list:
    kws = [kw for kw in KEYWORD_POOL if kw in text]
    return kws[:5] if kws else [group]


def make_title(text: str) -> str:
    clean = re.sub(r"\s+", " ", text).strip()
    first = re.split(r"[。；：\n]", clean, maxsplit=1)[0].strip()
    return (first[:45] + "…") if len(first) > 46 else (first or "宣達事項")


def split_top_items(cell_text: str) -> list:
    text = cell_text.replace("\r\n", "\n").replace("\r", "\n").strip()
    if not text or text in ("無", "無。", "本月份無宣達事項", "本月無宣達事項", "（無）", "(無)", "-"):
        return []
    blocks, current = [], []
    top_num_re = re.compile(r"^\s*([一二三四五六七八九十]{1,3})、\s*(.*)$")
    for line in text.split("\n"):
        s = line.strip()
        if not s:
            continue
        m = top_num_re.match(s)
        if m:
            if current:
                blocks.append("\n".join(current).strip())
            current = [m.group(2).strip() or s]
        else:
            current.append(s)
    if current:
        blocks.append("\n".join(current).strip())
    return [b for b in blocks if b and b not in ("無", "無。")]


def parse_ym(text: str):
    m = re.search(r"(\d{2,3})\s*年\s*(\d{1,2})\s*月", text)
    return (int(m.group(1)), int(m.group(2))) if m else (None, None)


# ---- 文號擷取（修正版）----------------------------------------------------
# 只接受「機關名＋日期＋發文字號」的標準結構，不再把「請各機關依」「關確依」等前綴雜字吞進來。
_AG = r"(?:法務部矯正署|矯正署|法務部|本署|行政院|衛生福利部|勞動部|內政部|司法院|教育部)"
_DT = r"\d{2,3}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日"
_NUM = r"字第\s*[0-9]{5,15}\s*號(?:函|書函|令|公告)?"
_ANY = r"[一-鿿0-9]{1,8}"
_KNOWN = r"[法院部衛勞內教][一-鿿0-9]{1,7}"
DOC_REF_RE = re.compile(
    rf"(?:(?P<ag1>{_AG})\s*於?\s*)?(?P<dt1>{_DT})\s*[以依]?\s*(?:(?P<ag2>{_AG})\s*)?(?P<w1>{_ANY}{_NUM})"
    rf"|(?:(?P<ag3>{_AG})\s*)?(?P<w3>{_KNOWN}{_NUM})"
)


def _squash(s):
    return re.sub(r"\s+", "", s or "")


def extract_doc_ref(text: str) -> str:
    norm = text.translate(str.maketrans("０１２３４５６７８９", "0123456789"))
    found, seen = [], set()
    for m in DOC_REF_RE.finditer(norm):
        ref = (
            _squash(m.group("ag1") or m.group("ag2") or m.group("ag3"))
            + _squash(m.group("dt1"))
            + _squash(m.group("w1") or m.group("w3"))
        )
        num = re.search(r"第(\d+)號", ref)
        key = num.group(1) if num else ref
        if key not in seen:
            seen.add(key)
            found.append(ref)
    return "、".join(found)


def detect_group(filename: str, full_text: str):
    """回傳 (組別, 是否為猜測)。找不到組別時退回「安全督導組」並由呼叫端提出警告。"""
    for g in GROUPS:
        if g in filename or g in full_text[:200]:
            return g, False
    return "安全督導組", True


def convert_doc_to_docx(doc_path: str, tmp_dir: str) -> str:
    out_path = os.path.join(tmp_dir, os.path.splitext(os.path.basename(doc_path))[0] + ".docx")
    # 路徑改以環境變數傳入，檔名含 $ ' ` 等字元時不會被 PowerShell 誤解析
    ps_cmd = """
$w = New-Object -ComObject Word.Application
$w.Visible = $false
$w.DisplayAlerts = 0
try {
  $d = $w.Documents.Open($env:BULLETIN_DOC_IN, $false, $true)
  $d.SaveAs2($env:BULLETIN_DOC_OUT, 12)
  $d.Close($false)
} finally {
  $w.Quit()
}
"""
    env = dict(os.environ, BULLETIN_DOC_IN=doc_path, BULLETIN_DOC_OUT=out_path)
    subprocess.run(["powershell", "-NoProfile", "-Command", ps_cmd], check=True, env=env)
    return out_path


def parse_docx_file(docx_path: str, orig_filename: str):
    """回傳 (rows, group, guessed)；rows = [(group, year, month, item_text), ...]（尚未編號）。"""
    import docx

    doc = docx.Document(docx_path)
    header_text = "\n".join(p.text for p in doc.paragraphs[:5])
    if doc.tables and doc.tables[0].rows:
        header_text += "\n" + " ".join(c.text for c in doc.tables[0].rows[0].cells)
    group, guessed = detect_group(orig_filename, header_text)
    fallback_y, fallback_m = parse_ym(orig_filename)

    rows = []
    for table in doc.tables:
        for row in table.rows:
            if len(row.cells) < 2:
                continue
            year, month = parse_ym(row.cells[0].text.strip())
            if year is None:
                continue
            for item_text in split_top_items(row.cells[1].text.strip()):
                rows.append((group, year, month, item_text))

    # 若為純段落格式（非表格）且檔名含年月
    if not rows and fallback_y is not None:
        body_text = "\n".join(p.text.strip() for p in doc.paragraphs if p.text.strip())
        for item_text in split_top_items(body_text):
            rows.append((group, fallback_y, fallback_m, item_text))
    return rows, group, guessed


def build_item(group, year, month, text, counters):
    """依「組別＋年月」累計編號：同一個月份出現在多列、或日後補匯，id / itemNo 都不會重複。"""
    k = (group, year, month)
    counters[k] = counters.get(k, 0) + 1
    idx = counters[k]
    return {
        "id": f"custom-{group}-{year}-{month:02d}-{idx}",
        "group": group,
        "year": year,
        "month": month,
        "ymLabel": f"{year}年{month}月",
        "itemNo": idx,
        "category": classify_category(text),
        "docRef": extract_doc_ref(text),
        "title": make_title(text),
        "content": text,
        "keywords": extract_keywords(text, group),
    }


def dedupe_key(group, year, month, text):
    return (group, year, month, _squash(text))


class ExistingDataError(RuntimeError):
    pass


def load_existing_custom_items() -> list:
    """讀取既有的 extraItems。檔案存在但解析失敗時「拋出錯誤」，絕不回傳空清單（避免後續覆寫造成資料遺失）。"""
    if not os.path.exists(CUSTOM_JS):
        return []
    with open(CUSTOM_JS, "r", encoding="utf-8") as f:
        raw = f.read()
    m = re.search(r"const\s+extraItems\s*=\s*", raw)
    if not m:
        raise ExistingDataError("custom-bulletins.js 內找不到 `const extraItems = ` 區段（檔案可能被手動修改）")
    try:
        items, _ = json.JSONDecoder().raw_decode(raw[m.end():])
    except ValueError as e:
        raise ExistingDataError(f"custom-bulletins.js 內的 extraItems 不是合法 JSON：{e}")
    if not isinstance(items, list):
        raise ExistingDataError("custom-bulletins.js 的 extraItems 不是陣列")
    return items


def backup_custom_js():
    if not os.path.exists(CUSTOM_JS):
        return None
    os.makedirs(BACKUP_DIR, exist_ok=True)
    dst = os.path.join(BACKUP_DIR, "custom-bulletins." + datetime.now().strftime("%Y%m%d-%H%M%S-%f") + ".js")
    shutil.copy2(CUSTOM_JS, dst)
    return dst


def save_custom_items(items: list):
    js_content = f"""// 本檔存放「116年1月起每月新增匯入」的宣達事項（採只增不蓋累加模式，不會覆蓋 100-115年基礎資料）
(function () {{
  const extraItems = {json.dumps(items, ensure_ascii=False, indent=2)};

  if (window.BULLETINS_DATA && Array.isArray(window.BULLETINS_DATA.items) && extraItems.length) {{
    window.BULLETINS_DATA.items = extraItems.concat(window.BULLETINS_DATA.items);
  }}
}})();
"""
    tmp_path = CUSTOM_JS + ".tmp"
    with open(tmp_path, "w", encoding="utf-8") as f:
        f.write(js_content)
    os.replace(tmp_path, CUSTOM_JS)  # 原子替換：寫到一半失敗不會留下半個檔案


def archive_file(full_path: str):
    name = os.path.basename(full_path)
    dst = os.path.join(ARCHIVE_DIR, name)
    if os.path.exists(dst):
        stem, ext = os.path.splitext(name)
        dst = os.path.join(ARCHIVE_DIR, f"{stem}_{datetime.now().strftime('%Y%m%d-%H%M%S')}{ext}")
    shutil.move(full_path, dst)


def main():
    os.makedirs(INBOX_DIR, exist_ok=True)
    os.makedirs(ARCHIVE_DIR, exist_ok=True)

    candidates = [
        fn for fn in sorted(os.listdir(INBOX_DIR))
        if fn.lower().endswith((".docx", ".doc")) and not fn.startswith("~$")
    ]
    if not candidates:
        print("「待匯入新宣達/」資料夾內目前沒有新的 Word 檔案（.doc / .docx）。")
        return 0

    # 1) 先讀既有資料；讀不到就整個中止，Word 檔與資料庫都不動
    try:
        existing = load_existing_custom_items()
    except ExistingDataError as e:
        print(f"[中止] {e}")
        print("為避免覆蓋並遺失已匯入的資料，本次未做任何變更。請還原 備份/ 內最新的 custom-bulletins.*.js 後再執行。")
        return 1

    seen_keys = {dedupe_key(it.get("group"), it.get("year"), it.get("month"), it.get("content") or "") for it in existing}
    counters = {}
    for it in existing:
        k = (it.get("group"), it.get("year"), it.get("month"))
        counters[k] = max(counters.get(k, 0), int(it.get("itemNo") or 0))

    # 2) 解析所有檔案（此階段不搬檔、不寫檔）
    new_items, to_archive, added_count = [], [], 0
    with tempfile.TemporaryDirectory() as tmp_dir:
        for fn in candidates:
            full_path = os.path.join(INBOX_DIR, fn)
            try:
                docx_path = convert_doc_to_docx(full_path, tmp_dir) if fn.lower().endswith(".doc") else full_path
                rows, group, guessed = parse_docx_file(docx_path, fn)
            except Exception as e:
                print(f"[失敗] {fn}：{e}")
                continue
            if guessed:
                print(f"[警告] {fn}：檔名與表頭都找不到組別名稱，已暫歸「{group}」，請確認或將檔名加上組別（例如：教化輔導組_116年1月.docx）")
            if not rows:
                print(f"[略過] {fn}：沒有解析到任何宣達事項，檔案保留在待匯入資料夾，請確認表格格式（第1欄年月、第2欄內容）")
                continue
            file_added = 0
            for g, y, m, text in rows:
                key = dedupe_key(g, y, m, text)
                if key in seen_keys:
                    continue
                seen_keys.add(key)
                new_items.append(build_item(g, y, m, text, counters))
                added_count += 1
                file_added += 1
            to_archive.append(full_path)
            print(f"[完成] {fn}：解析 {len(rows)} 筆，新增 {file_added} 筆（完全相同的內容已自動略過）")

    if not to_archive:
        print("\n沒有成功解析的檔案，資料庫未變更。")
        return 1

    # 3) 先備份、再原子寫入；寫入成功後才封存 Word 原檔
    try:
        bak = backup_custom_js()
        save_custom_items(existing + new_items)
    except Exception as e:
        print(f"[失敗] 寫入 custom-bulletins.js 失敗：{e}")
        print("Word 原檔仍保留在「待匯入新宣達/」，資料庫未變更。請確認檔案未被其他程式占用後重新執行。")
        return 1
    for p in to_archive:
        try:
            archive_file(p)
        except Exception as e:
            print(f"[警告] 無法封存 {os.path.basename(p)}：{e}（資料已寫入；請手動移走，避免重複匯入）")

    print(f"\n全部處理完成！本次新增 {added_count} 筆，累計自訂月份資料共 {len(existing) + len(new_items)} 筆（100-115年基礎資料完整保留）。")
    if bak:
        print(f"舊版已備份：{bak}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
