# PlatformIO pre-script (extra_scripts in platformio.ini): writes lib/board_update/fw_version.h, the version and the
# build number of the program that is about to be built.
#   FW_VERSION  "2026.12.19-168ec18"   the date and the short id of the commit the build was made from (a "+" at the end:
#                                      there are changes to the sources that are not committed; docs/firmware does not count)
#   FW_BUILD    187                    the number of commits so far: a bigger number is a newer program. A board offers
#                                      "update" only when the website has a bigger one than it runs.
# The file is only written when its content changes, so that a build without a new commit is not rebuilt.
import os
import subprocess
import time

Import("env")  # noqa: F821  (PlatformIO)

root = env.subst("$PROJECT_DIR")  # noqa: F821


def git(*args):
    try:
        out = subprocess.check_output(["git"] + list(args), cwd=root, stderr=subprocess.DEVNULL)
        return out.decode().strip()
    except Exception:
        return ""


count = git("rev-list", "--count", "HEAD") or "0"
short = git("rev-parse", "--short", "HEAD") or "local"
date = git("log", "-1", "--format=%cd", "--date=format:%Y.%m.%d") or time.strftime("%Y.%m.%d")
# docs/firmware holds the programs this very script helps to build: they are results, not sources, so a build that has just
# rewritten them must not make the next build (the other set of boards) look "changed".
dirty = "+" if git("status", "--porcelain", "--untracked-files=no", "--", ".", ":(exclude)docs/firmware") else ""

content = '#define FW_VERSION "%s-%s%s"\n#define FW_BUILD %s\n' % (date, short, dirty, count)
path = os.path.join(root, "lib", "board_update", "fw_version.h")
old = ""
if os.path.exists(path):
    with open(path) as f:
        old = f.read()
if old != content:
    with open(path, "w") as f:
        f.write(content)
