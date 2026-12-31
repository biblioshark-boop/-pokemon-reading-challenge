from pathlib import Path
import json
import runpy

ROOT = Path(__file__).resolve().parent
BASE_PREPARE = ROOT / "cloudflare_prepare_base.py"
DIST_INDEX = ROOT / "dist" / "index.html"
PATCH_FILE = ROOT / "pokemon-save-conflict-guard.patch.json"
MAX_CF_ASSET = 25 * 1024 * 1024

# Run the existing, already-reviewed Cloudflare preparation unchanged first.
runpy.run_path(str(BASE_PREPARE), run_name="__main__")

if not DIST_INDEX.exists():
    raise SystemExit("ERROR: Base Cloudflare preparation did not create dist/index.html.")
if not PATCH_FILE.exists():
    raise SystemExit("ERROR: Pokémon save conflict guard patch file is missing.")

text = DIST_INDEX.read_text(encoding="utf-8")
changes = json.loads(PATCH_FILE.read_text(encoding="utf-8"))
for index, change in enumerate(changes, start=1):
    old = change["old"]
    new = change["new"]
    matches = text.count(old)
    if matches != 1:
        raise SystemExit(
            f"ERROR: Save conflict guard patch #{index} expected exactly one match, found {matches}. Stop and review before deploying."
        )
    text = text.replace(old, new, 1)

prompt_patch = ROOT / "pokemon-prompt-shiny.patch.json"
for index, change in enumerate(json.loads(prompt_patch.read_text(encoding="utf-8")), start=1):
    if text.count(change["old"]) != 1:
        raise SystemExit(f"ERROR: Prompt shiny patch #{index} context changed; review before deploying.")
    text = text.replace(change["old"], change["new"], 1)

my_team_bonus_patch = ROOT / "pokemon-my-team-bonus-points.patch.json"
for index, change in enumerate(json.loads(my_team_bonus_patch.read_text(encoding="utf-8")), start=1):
    if text.count(change["old"]) != 1:
        raise SystemExit(f"ERROR: My Team bonus points patch #{index} context changed; review before deploying.")
    text = text.replace(change["old"], change["new"], 1)

my_team_personal_patch = ROOT / "pokemon-my-team-personal-contribution.patch.json"
for index, change in enumerate(json.loads(my_team_personal_patch.read_text(encoding="utf-8")), start=1):
    if text.count(change["old"]) != 1:
        raise SystemExit(f"ERROR: My Team personal contribution patch #{index} context changed; review before deploying.")
    text = text.replace(change["old"], change["new"], 1)

text = text.replace("20261002184000", "20261013202000", 2)
text = text.replace("Patch #279 — One-time Admin Pumpkin Spawns", "Patch #303 — My Team Container Width Fix")
faq_gate = "if(requiresTeamSelection()&&!['home','settings'].includes(n)){"
if text.count(faq_gate) != 1:
    raise SystemExit("ERROR: FAQ navigation gate context changed; review before deploying.")
text = text.replace(faq_gate, "if(requiresTeamSelection()&&!['home','settings','faq'].includes(n)){", 1)

# My Team's responsive HUD is defined in the source markup and stylesheet.
# Do not move its panels back into the retired right rail at runtime.

import shutil
shutil.copyfile(ROOT / "rf-challenge-welcome.js", ROOT / "dist" / "rf-challenge-welcome.js")
shutil.copyfile(ROOT / "rf-delibird-winter.js", ROOT / "dist" / "rf-delibird-winter.js")
shutil.copyfile(ROOT / "styles" / "delibird-winter.css", ROOT / "dist" / "assets" / "delibird-winter.css")
# Keep the event optional and independent of the trainer-card renderer.
text = text.replace('</head>', '<link rel="stylesheet" href="assets/delibird-winter.css?v=20261201"></head>', 1)
body_close = text.rfind('</body>')
if body_close == -1:
    raise SystemExit('ERROR: Winter event could not locate the document body closing tag.')
text = text[:body_close] + '<script defer src="rf-delibird-winter.js?v=2026120102"></script>' + text[body_close:]
date_anchor = 'const titleValue=cleanPastedBookText(bookTitle.value).trim();'
if text.count(date_anchor) != 1:
    raise SystemExit('ERROR: Winter book date validation anchor changed.')
text = text.replace(date_anchor, date_anchor + '''\nconst finishDate=document.getElementById("bookDateRead")?.value||"";
const centralToday=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Chicago",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
if(finishDate && finishDate>centralToday){toast("Date Read cannot be in the future.");return;}''', 1)
book_anchor = 'rating:bookRatingValue(previous)};'
if text.count(book_anchor) != 1:
    raise SystemExit('ERROR: Winter stable reading identity anchor changed.')
text = text.replace(book_anchor, '''rating:bookRatingValue(previous),winterReadingId:previous?.winterReadingId||(previous?.dateRead&&normalizedBookIdentity(previous)?"legacy:"+currentPokemonId+":"+normalizedBookIdentity(previous).replace("|||"," "+String.fromCharCode(31))+":"+previous.dateRead:"id:"+crypto.randomUUID())};''', 1)
saved_anchor = 'toast("Book saved");'
if text.count(saved_anchor) != 1:
    raise SystemExit('ERROR: Winter saved book refresh anchor changed.')
text = text.replace(saved_anchor, saved_anchor+'window.rfDelibirdRefresh?.();', 1)
gym_changes = [
    ('<input id="gymBookCover" placeholder="Cover URL (optional)">', '<label for="gymBookDateRead">Date Finished (required for winter gifts)</label><input id="gymBookDateRead" type="date"><input id="gymBookCover" placeholder="Cover URL (optional)">'),
    ('gymBookTitle.value="";gymBookAuthor.value="";gymBookCover.value="";', 'gymBookTitle.value="";gymBookAuthor.value="";gymBookCover.value="";document.getElementById("gymBookDateRead").value="";'),
    ('const cover=gymBookCover.value.trim();', 'const cover=gymBookCover.value.trim();\nconst dateRead=document.getElementById("gymBookDateRead").value;\nconst today=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Chicago",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());\nif(dateRead&&dateRead>today)return toast("Date Finished cannot be in the future.");'),
    ('const probe={books:[{title,author}]};', 'const probe={books:[{title,author,dateRead}]};'),
    ('book_cover_url:cover||null\n},{keepModalOpen:useForDex});','book_cover_url:cover||null,book_date_read:dateRead||null\n},{keepModalOpen:useForDex});'),
    ('const gymBook={title,author,cover};','const gymBook={title,author,cover,dateRead,winterReadingId:"id:"+crypto.randomUUID()};'),
    ('completion_source:null,book_title:null,book_author:null,book_cover_url:null,updated_at:now','completion_source:null,book_title:null,book_author:null,book_cover_url:null,book_date_read:null,updated_at:now'),
]
for old, new in gym_changes:
    if text.count(old) != 1:
        raise SystemExit('ERROR: Winter gym book context changed: '+old[:80])
    text = text.replace(old,new,1)
DIST_INDEX.write_text(text, encoding="utf-8")
if DIST_INDEX.stat().st_size > MAX_CF_ASSET:
    raise SystemExit("ERROR: Prepared index.html exceeds Cloudflare's 25 MiB limit after save conflict guard.")

print("SUCCESS: Pokémon patches applied to dist/index.html.")
