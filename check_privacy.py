"""Check indexed content, reporting only file names and rule names."""
import re
import subprocess
import sys
from pathlib import PurePosixPath

RULES = {
    "private key": rb"-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----",
    "credential": rb"(?:gh[pousr]_|github_pat_|sk-)[\w-]{20,}|AKIA[A-Z0-9]{16}",
    "private address": rb"\.ts\.net\b|\b(?:192\.168|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.\d+\.\d+\b",
    "personal path": rb"(?i)[a-z]:[/\\]+(?:users|personal [a-z]+)[/\\]+",
    "project or device ID": rb"(?i)\b[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}\b",
}


def main():
    failed = False
    paths = subprocess.check_output(["git", "ls-files", "-z"]).split(b"\0")
    for raw in filter(None, paths):
        name = raw.decode("utf-8")
        path = PurePosixPath(name)
        if name == ".witchup/project.yaml" or path.name in {
                "home.json", "installation.json", "providers.json", ".env", "credentials.json"}:
            print(ascii(name), "local configuration")
            failed = True
        content = subprocess.check_output(["git", "show", ":" + name])
        for rule, pattern in RULES.items():
            if re.search(pattern, content):
                print(ascii(name), rule)
                failed = True
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
