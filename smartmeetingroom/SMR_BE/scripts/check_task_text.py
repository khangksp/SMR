"""So bản Python (app/helpers/TaskText.py) với bản web (SMR_FE/src/utils/taskText.ts) của việc đặt tên việc ngắn và
rút thời hạn: chạy cả hai trên bảng mẫu trong tests/services/test_task_text.py (và các file JSON đưa thêm, mỗi file
là danh sách chuỗi hoặc {"text": …}), in các chỗ khác nhau. Cần Node.js ≥ 22.6 (tự bỏ kiểu TypeScript khi chạy).

    python scripts/check_task_text.py [thêm_mẫu.json ...]
"""

import json
import os
import subprocess
import sys
import tempfile
from datetime import date

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

from app.helpers.TaskText import find_deadline, suggest_task_name  # noqa: E402
from tests.services.test_task_text import CASES  # noqa: E402

TS_FILE = os.path.join(os.path.dirname(ROOT), "SMR_FE", "src", "utils", "taskText.ts")
NODE = """
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const [mod, src, out] = process.argv.slice(1);
const T = await import(pathToFileURL(mod).href);
const texts = JSON.parse(readFileSync(src, "utf8"));
writeFileSync(out, JSON.stringify(texts.map((t) => [T.suggestTaskName(t), T.findDeadline(t, new Date(2026, 2, 1))])));
"""


def main():
    texts = [c[0] for c in CASES]
    for path in sys.argv[1:]:
        texts += [x["text"] if isinstance(x, dict) else x for x in json.load(open(path, encoding="utf-8"))]
    ref = date(2026, 3, 1)
    py = [[suggest_task_name(t), (lambda d: d.isoformat() if d else None)(find_deadline(t, ref))] for t in texts]
    with tempfile.TemporaryDirectory() as tmp:
        src, out = os.path.join(tmp, "in.json"), os.path.join(tmp, "out.json")
        json.dump(texts, open(src, "w", encoding="utf-8"), ensure_ascii=False)
        subprocess.run(["node", "--input-type=module", "-e", NODE, TS_FILE, src, out], check=True)
        ts = json.load(open(out, encoding="utf-8"))
    diff = [i for i in range(len(texts)) if py[i] != ts[i]]
    for i in diff[:30]:
        print(f"- {texts[i][:100]}\n  python: {py[i]}\n  web:    {ts[i]}")
    print(f"{len(texts)} mẫu, khác nhau: {len(diff)}")
    sys.exit(1 if diff else 0)


if __name__ == "__main__":
    main()
