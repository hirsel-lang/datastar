import json
import sys

with open(sys.argv[1], encoding="utf-8") as source:
    card = json.load(source)

packages = card["packages"]
datastar = [p for p in packages if p["id"] == "hirsel.ai/datastar@2"]
if len(datastar) != 1:
    raise SystemExit("expected one packed datastar binding")
package = datastar[0]["card"]
if not package["reached"]:
    raise SystemExit("no datastar exports were reached by the dispatch board")
for export, reach in package["reached"].items():
    if reach["kinds"] or reach["unresolved"] is not None or reach["contained"] or reach["provided"]:
        raise SystemExit(f"unexpected authority in {export}: {reach}")
