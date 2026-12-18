# Third-party skills

Installed as instruction files only (Markdown). Their scripts, Python libraries and JavaScript snippets were not copied.

| Folder | Source | Licence | Commit date |
|---|---|---|---|
| `instagram-skills/` | https://github.com/sergebulaev/instagram-skills | MIT (`instagram-skills/LICENSE`) | 27 Oct 2026 |
| `social/`, `community-marketing/`, `events/`, `churn-prevention/`, `marketing-psychology/`, `copywriting/`, `referrals/`, `emails/` | https://github.com/coreyhaines31/marketingskills | MIT (`LICENSE` in each folder) | 29 Oct 2026 |
| `humanizer/` | https://github.com/blader/humanizer | MIT (`humanizer/LICENSE`) | 2 Nov 2026 |
| `viral-hook-writer/`, `ab-hook-tester/`, `caption-and-hashtags/`, `content-audit/`, `content-calendar/`, `content-research/`, `virality/` | https://github.com/Ootto-AI/claude-content-skills (commit 3a63a14) | MIT (`LICENSE` in each folder) | 2 Nov 2026 |

`instagram-skills` is used in draft-only mode. Publishing goes through Supermetrics, as set out in `dubai-bachata-social/SKILL.md`.

## Added 18 Dec 2026 (from @felix.about.ai reel "5 new Claude skills")

Installed as full skill folders (instructions plus their scripts), since these skills run their own tooling. Scripts were checked for network calls before install.

| Folder | Source | Licence | Commit |
|---|---|---|---|
| `antialgorithm/` | https://github.com/mankidev/antialgorithm | MIT | c40b602 (18 Dec 2026) |
| `scrolltide-ai-studio/` | https://github.com/scrolltide/ai-studio-skill | MIT for the skill; `library/` builds are under Scrolltide's own terms and are **not committed** (public repo, no redistribution). Re-fetch them from the source repo. | c8f31ea (3 Dec 2026) |
| `visualize/` | https://github.com/Aaryan1524/Visualize (the one shown in Felix's reel; replaced careerhackeralex/visualize) | MIT | b4811cf (14 Dec 2026). The 117 MB `gallery/` and most of `examples/` were left out; the 5 reference examples SKILL.md names are kept. Needs Node 24+ and `npm install` inside the folder. |
| `cartoon-3d-short/`, `captions/` | https://github.com/fahniazz/claude-shorts-skills (Felix's "Claude Shorts"; replaced AgriciDaniel/claude-shorts). The two Minecraft skills in the pack were not installed. | MIT | e744eb1 (16 Dec 2026) |
| `sprite-stacking/` | https://github.com/danielwh2/sprite-stacking | MIT | d375859 (17 Dec 2026) |

`cartoon-3d-short/` needs Node 20+, Remotion with `@remotion/three`, Python 3 (Pillow, numpy) and ffmpeg. Voice-over uses the ElevenLabs API (`templates/scripts/eleven_voice.py`) and needs an ElevenLabs key. `captions/` uses `cartoon-3d-short/templates/scripts/captions.py`.
